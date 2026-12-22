import { createHash } from 'node:crypto'
import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { redis as defaultRedis } from '../lib/redis.js'
import { ApiError } from '../utils/ApiError.js'
import { publishBallEvent } from '../websocket/ballEvents.js'
import { publishRealtimeMessage } from '../websocket/realtimeBridge.js'
import {
  SIMULATOR_DEFAULT_INTERVAL_MS,
  SIMULATOR_DEFAULT_LOCK_TTL_MS,
  SIMULATOR_MATCH_ID,
  SIMULATOR_MAX_INTERVAL_MS,
  simulatorControlKey,
  simulatorLockKey,
} from '../simulator/constants.js'
import { parseDistributionConfig } from '../simulator/distribution.js'
import { generateDelivery } from '../simulator/engine.js'
import { createRedisLeaseLock } from '../simulator/leaseLock.js'
import { formatOvers, isInningsComplete } from '../simulator/rules.js'
import { createPrismaSimulatorStore } from '../simulator/store.js'
import { createPushQueue, pushQueue as defaultPushQueue } from './push-queue.service.js'

const FATAL_ERROR_CODES = new Set([
  'MATCH_NOT_FOUND',
  'HISTORICAL_MATCH_READ_ONLY',
  'MATCH_NOT_LIVE',
])

function toIso(value) {
  if (!value) return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function simulatorEventId(matchId, seq) {
  const digest = createHash('sha256').update(String(matchId)).digest('hex').slice(0, 16)
  return `sim:${digest}:${seq}`
}

function serializeBall(ball, innings, wicketDetails = null) {
  const wicket =
    wicketDetails && typeof wicketDetails === 'object'
      ? {
          batterName: wicketDetails.batterName ?? wicketDetails.batter ?? null,
          bowlerName: wicketDetails.bowlerName ?? wicketDetails.bowler ?? null,
          dismissalType: wicketDetails.dismissalType ?? null,
          fielderName: wicketDetails.fielderName ?? null,
          dismissedBatterRuns: wicketDetails.dismissedBatterRuns ?? null,
          dismissedBatterBalls: wicketDetails.dismissedBatterBalls ?? null,
          description: wicketDetails.description ?? null,
        }
      : null

  return {
    id: ball?.id ?? null,
    matchId: ball?.matchId ?? innings.matchId ?? null,
    inningsId: ball?.inningsId ?? innings.id ?? null,
    seq: ball?.seq ?? null,
    overNumber: ball?.overNumber ?? null,
    ballNumber: ball?.ballNumber ?? null,
    batter: ball?.batterName ?? ball?.batter ?? null,
    nonStriker: ball?.nonStrikerName ?? ball?.nonStriker ?? null,
    bowler: ball?.bowlerName ?? ball?.bowler ?? null,
    runs: ball?.totalRuns ?? ball?.runs ?? null,
    runsOffBat: ball?.runsOffBat ?? null,
    extras: ball?.extras ?? 0,
    extraType: ball?.extraType ?? null,
    isLegal: ball?.legalDelivery ?? ball?.isLegal ?? null,
    isWicket: Boolean(ball?.isWicket ?? wicket),
    wicket,
    deliveredAt: toIso(ball?.deliveredAt ?? ball?.createdAt),
  }
}

function serializeSnapshot(snapshot) {
  if (!snapshot) return null
  const runs = Number(snapshot.runs ?? 0)
  const wickets = Number(snapshot.wickets ?? 0)
  const legalBalls = Number(snapshot.legalBalls ?? 0)
  return {
    id: snapshot.id ?? null,
    revision: snapshot.revision ?? null,
    lastBallSeq: snapshot.lastBallSeq ?? null,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    extrasTotal: Number(snapshot.extrasTotal ?? 0),
    runRate: Number(snapshot.runRate ?? 0),
    target: snapshot.target ?? null,
    requiredRunRate:
      snapshot.requiredRunRate === null || snapshot.requiredRunRate === undefined
        ? null
        : Number(snapshot.requiredRunRate),
    createdAt: toIso(snapshot.createdAt),
  }
}

export function createSimulatorService(options = {}) {
  const {
    store = createPrismaSimulatorStore(),
    redis = defaultRedis,
    pushQueue: pushQueueOption = null,
    broadcast = null,
    log = defaultLogger,
    distribution: distributionOption = undefined,
    intervalMs = env.simulator?.intervalMs ?? SIMULATOR_DEFAULT_INTERVAL_MS,
    lockTtlMs = env.simulator?.lockTtlMs ?? SIMULATOR_DEFAULT_LOCK_TTL_MS,
    rng = Math.random,
    now = () => new Date(),
    lockFactory = createRedisLeaseLock,
    remoteStopWaitMs = 750,
  } = options

  if (!Number.isFinite(intervalMs) || intervalMs < 10 || intervalMs > SIMULATOR_MAX_INTERVAL_MS) {
    throw new RangeError(
      `Simulator intervalMs must be between 10 and ${SIMULATOR_MAX_INTERVAL_MS} ms (at least one delivery every three seconds).`,
    )
  }
  if (!Number.isFinite(lockTtlMs) || lockTtlMs <= 0) {
    throw new RangeError('Simulator lockTtlMs must be a positive number.')
  }
  if (!redis) throw new TypeError('createSimulatorService requires a Redis client.')

  const distribution =
    distributionOption !== undefined
      ? parseDistributionConfig(distributionOption)
      : parseDistributionConfig(env.simulator?.distribution ?? null)

  const notificationQueue =
    pushQueueOption ??
    (redis === defaultRedis ? defaultPushQueue : createPushQueue({ redisClient: redis }))
  const runners = new Map()

  function enqueuePushEvent({ matchId, eventType, seq, batterName = null }) {
    void notificationQueue.enqueueEvent({ matchId, eventType, seq, batterName }).catch((error) => {
      log.warn('push notification queue enqueue failed', {
        matchId,
        eventType,
        errorName: error?.name ?? 'Error',
      })
    })
  }

  async function publishEvent(matchId, data, type = 'match.event') {
    const message = { room: `match:${matchId}`, frame: { type, data } }
    try {
      if (typeof broadcast === 'function') {
        await broadcast(message)
      } else if (type === 'match.event' && data?.kind === 'ball') {
        // Normalized ball frames travel the shared Redis channel used by every
        // producer, so the WebSocket bridge has a single ingest path.
        await publishBallEvent(redis, {
          matchId,
          ball: data,
          source: data.source ?? 'SIMULATOR',
        })
      } else {
        await publishRealtimeMessage(redis, message)
      }
    } catch (error) {
      log.warn('simulator broadcast failed', { matchId, type, error })
    }
  }

  async function resetMatchState(matchId, reason) {
    const summary = await store.resetMatch(matchId)
    await publishEvent(matchId, {
      kind: 'match.reset',
      matchId,
      reason,
      resetAt: toIso(now()),
      summary,
    })
    return { delivered: false, reset: true, reason, summary }
  }

  function waitForNextTick(controller, ms) {
    return new Promise((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        controller.wake = null
        controller.timer = null
        resolve()
      }
      const timer = setTimeout(finish, ms)
      controller.timer = timer
      controller.wake = () => {
        clearTimeout(timer)
        finish()
      }
    })
  }

  async function tickOnce(matchId) {
    const state = await store.loadMatch(matchId)
    if (!state) {
      throw new ApiError('Match not found.', { status: 404, code: 'MATCH_NOT_FOUND' })
    }

    if (state.status === 'COMPLETED') {
      return resetMatchState(matchId, 'auto_reset_after_completion')
    }
    if (state.status !== 'LIVE') {
      return { delivered: false, skipped: true, reason: `MATCH_${state.status}` }
    }

    const openInnings = [...(state.innings ?? [])]
      .filter((innings) => innings.status === 'IN_PROGRESS')
      .sort((left, right) => right.inningsNumber - left.inningsNumber)[0]

    if (!openInnings) {
      if (matchId === SIMULATOR_MATCH_ID) {
        return resetMatchState(matchId, 'auto_reset_missing_innings')
      }
      throw new ApiError('No open innings for this match.', {
        status: 409,
        code: 'INNINGS_COMPLETED',
      })
    }

    if (
      isInningsComplete({
        runs: openInnings.runs,
        wickets: openInnings.wickets,
        legalBalls: openInnings.legalBalls,
        target: openInnings.target,
        oversPerInnings: state.oversPerInnings,
      })
    ) {
      if (matchId === SIMULATOR_MATCH_ID) {
        return resetMatchState(matchId, 'auto_reset_completed_innings')
      }
      return { delivered: false, skipped: true, reason: 'INNINGS_ALREADY_COMPLETE' }
    }

    const generated = generateDelivery({
      match: state,
      innings: openInnings,
      distribution,
      rng,
      deliveredAt: now(),
    })

    const persisted = await store.recordDelivery({
      matchId,
      inningsId: openInnings.id,
      seq: generated.delivery.seq,
      overNumber: generated.delivery.overNumber,
      ballNumber: generated.delivery.ballNumber,
      batterName: generated.delivery.batterName,
      nonStrikerName: generated.delivery.nonStrikerName,
      bowlerName: generated.delivery.bowlerName,
      runsOffBat: generated.delivery.runsOffBat,
      extras: generated.delivery.extras,
      extraType: generated.delivery.extraType,
      isWicket: generated.delivery.isWicket,
      wicket: generated.delivery.wicket,
      source: 'SIMULATOR',
      eventId: simulatorEventId(matchId, generated.delivery.seq),
      deliveredAt: generated.delivery.deliveredAt,
      autoProgress: true,
    })

    if (persisted?.idempotent) {
      return {
        delivered: false,
        duplicate: true,
        seq: persisted.ball?.seq ?? generated.delivery.seq,
      }
    }

    // Every delivery is committed by recordDelivery above before any broadcast.
    const ball = persisted.ball ?? generated.delivery
    const snapshot = persisted.snapshot ?? null
    const completion = persisted.completion ?? null
    if (ball.isWicket ?? generated.delivery.isWicket) {
      enqueuePushEvent({
        matchId,
        eventType: 'wicket',
        seq: ball.seq ?? generated.delivery.seq,
        batterName: persisted.wicket?.batterName ?? generated.delivery.wicket?.batterName,
      })
    }
    if (completion?.inningsCompleted) {
      enqueuePushEvent({
        matchId,
        eventType: completion.matchCompleted ? 'match_result' : 'innings_completed',
        seq: ball.seq ?? generated.delivery.seq,
      })
    }
    const payload = {
      kind: 'ball',
      matchId,
      inningsId: openInnings.id,
      inningsNumber: openInnings.inningsNumber ?? null,
      seq: ball.seq ?? generated.delivery.seq,
      outcome: generated.outcome,
      ball: serializeBall(ball, openInnings, persisted.wicket),
      snapshot: serializeSnapshot(snapshot),
      completion,
      source: 'SIMULATOR',
    }

    await publishEvent(matchId, payload)

    if (completion?.inningsCompleted) {
      await publishEvent(matchId, {
        kind: 'innings.completed',
        matchId,
        inningsId: openInnings.id,
        inningsNumber: completion.inningsNumber ?? openInnings.inningsNumber ?? null,
        nextInningsId: completion.nextInningsId ?? null,
        matchCompleted: completion.matchCompleted === true,
        winnerTeamId: completion.winnerTeamId ?? null,
        resultSummary: completion.resultSummary ?? null,
        target: completion.target ?? null,
      })
    }

    return {
      delivered: true,
      seq: ball.seq ?? generated.delivery.seq,
      outcome: generated.outcome,
      completion,
    }
  }

  async function runLoop(controller) {
    const { matchId } = controller
    try {
      while (!controller.stopped && controller.lock.isHeld()) {
        let control = null
        try {
          control = await redis.get(simulatorControlKey(matchId))
        } catch (error) {
          log.warn('simulator control read failed', { matchId, error })
        }
        if (control === 'stopped') {
          controller.stopReason = 'stop_signal'
          controller.stopped = true
          break
        }

        let stillOwner = false
        try {
          stillOwner = await controller.lock.verify()
        } catch (error) {
          controller.lockLost = 'verify_error'
          log.warn('simulator lease verification failed', { matchId, error })
        }
        if (!stillOwner) {
          controller.stopReason = controller.lockLost ?? 'lock_lost'
          controller.stopped = true
          break
        }

        const tickStartedAt = Date.now()
        try {
          const result = await tickOnce(matchId)
          if (result?.delivered) {
            controller.deliveries += 1
            controller.lastSeq = result.seq
          }
        } catch (error) {
          controller.errors += 1
          controller.lastError = error?.message ?? String(error)
          log.warn('simulator delivery failed', { matchId, error })
          if (FATAL_ERROR_CODES.has(error?.code)) {
            controller.stopReason = error.code
            controller.stopped = true
            break
          }
        }

        if (controller.stopped) break

        const elapsed = Date.now() - tickStartedAt
        const waitMs = Math.max(0, intervalMs - elapsed)
        if (waitMs > 0) await waitForNextTick(controller, waitMs)
      }
    } finally {
      controller.lock.stopRenewal?.()
      await controller.lock.release().catch((error) => {
        log.warn('simulator lock release failed', { matchId, error })
      })
      if (runners.get(matchId) === controller) runners.delete(matchId)
      controller.endedAt = now()
      const stopReason = controller.lockLost ?? controller.stopReason ?? 'loop_ended'
      await publishEvent(matchId, {
        kind: 'simulation.stopped',
        matchId,
        reason: stopReason,
        deliveries: controller.deliveries,
        errors: controller.errors,
        stoppedAt: toIso(controller.endedAt),
      })
    }
  }

  function alreadyRunningResponse(matchId, controller) {
    return {
      ok: true,
      action: 'start',
      matchId,
      started: false,
      running: true,
      alreadyRunning: true,
      intervalMs,
      lockTtlMs,
      startedAt: controller ? toIso(controller.startedAt) : null,
    }
  }

  async function start(matchId = SIMULATOR_MATCH_ID) {
    if (typeof matchId !== 'string' || matchId.trim().length === 0) {
      throw new ApiError('Match id is required.', { status: 400, code: 'VALIDATION_ERROR' })
    }

    const existing = runners.get(matchId)
    if (existing && !existing.stopped) {
      return alreadyRunningResponse(matchId, existing)
    }

    let controller = null
    const lock = lockFactory({
      redis,
      key: simulatorLockKey(matchId),
      ttlMs: lockTtlMs,
      renewalIntervalMs: Math.max(10, Math.floor(lockTtlMs / 3)),
      log,
      onLockLost: (reason) => {
        if (controller && !controller.stopped) {
          controller.lockLost = reason
          controller.stopped = true
          controller.wake?.()
        }
      },
    })

    const acquired = await lock.acquire()
    if (!acquired) {
      return alreadyRunningResponse(matchId, null)
    }

    const raced = runners.get(matchId)
    if (raced && !raced.stopped) {
      await lock.release().catch(() => {})
      return alreadyRunningResponse(matchId, raced)
    }

    try {
      const match = await store.ensureMatch(matchId)
      if (match.status === 'COMPLETED') {
        await store.resetMatch(matchId)
      } else if (match.status !== 'LIVE') {
        if (matchId === SIMULATOR_MATCH_ID) {
          await store.resetMatch(matchId)
        } else {
          throw new ApiError('Only live matches can be simulated.', {
            status: 409,
            code: 'MATCH_NOT_LIVE',
          })
        }
      }

      await redis.set(simulatorControlKey(matchId), 'running')

      controller = {
        matchId,
        lock,
        stopped: false,
        lockLost: null,
        stopReason: null,
        startedAt: now(),
        deliveries: 0,
        errors: 0,
        lastSeq: null,
        lastError: null,
        timer: null,
        wake: null,
        promise: null,
        endedAt: null,
      }
      runners.set(matchId, controller)

      await publishEvent(matchId, {
        kind: 'simulation.started',
        matchId,
        intervalMs,
        lockTtlMs,
        startedAt: toIso(controller.startedAt),
      })
      enqueuePushEvent({ matchId, eventType: 'match_started' })

      controller.promise = runLoop(controller)

      return {
        ok: true,
        action: 'start',
        matchId,
        started: true,
        running: true,
        alreadyRunning: false,
        intervalMs,
        lockTtlMs,
        startedAt: toIso(controller.startedAt),
      }
    } catch (error) {
      if (controller && runners.get(matchId) === controller) {
        controller.stopped = true
        runners.delete(matchId)
      }
      await lock.release().catch(() => {})
      throw error
    }
  }

  async function stop(matchId = SIMULATOR_MATCH_ID) {
    const controller = runners.get(matchId)
    let wasRunning = Boolean(controller && !controller.stopped)

    try {
      await redis.set(simulatorControlKey(matchId), 'stopped')
    } catch (error) {
      log.warn('simulator stop signal failed', { matchId, error })
    }

    if (controller) {
      controller.stopReason = 'admin_stop'
      controller.stopped = true
      controller.wake?.()
      try {
        await controller.promise
      } catch {
        // Loop errors are handled inside runLoop.
      }
      if (runners.get(matchId) === controller) runners.delete(matchId)
    } else {
      const lockKey = simulatorLockKey(matchId)
      let lockExists = Number(await redis.exists(lockKey).catch(() => 0)) > 0
      if (lockExists) {
        wasRunning = true
        const deadline = Date.now() + remoteStopWaitMs
        while (Date.now() < deadline) {
          await sleep(25)
          lockExists = Number(await redis.exists(lockKey).catch(() => 0)) > 0
          if (!lockExists) break
        }
        if (lockExists) {
          await redis.del(lockKey).catch(() => {})
        }
        await publishEvent(matchId, {
          kind: 'simulation.stopped',
          matchId,
          reason: 'admin_stop',
          remote: true,
          stoppedAt: toIso(now()),
        })
      }
    }

    return {
      ok: true,
      action: 'stop',
      matchId,
      running: false,
      wasRunning,
      stopped: true,
    }
  }

  async function reset(matchId = SIMULATOR_MATCH_ID) {
    const stopResult = await stop(matchId)
    await store.ensureMatch(matchId)
    const summary = await store.resetMatch(matchId)
    await publishEvent(matchId, {
      kind: 'match.reset',
      matchId,
      reason: 'admin_reset',
      resetAt: toIso(now()),
      summary,
    })
    return {
      ok: true,
      action: 'reset',
      matchId,
      running: false,
      reset: true,
      wasRunning: stopResult.wasRunning,
      summary,
    }
  }

  async function stopAll() {
    const matchIds = [...runners.keys()]
    await Promise.all(
      matchIds.map((matchId) =>
        stop(matchId).catch((error) => log.warn('simulator stopAll failed', { matchId, error })),
      ),
    )
  }

  async function getStatus(matchId = SIMULATOR_MATCH_ID) {
    const controller = runners.get(matchId)
    const lockExists = Number(await redis.exists(simulatorLockKey(matchId)).catch(() => 0)) > 0
    return {
      matchId,
      running: lockExists || Boolean(controller && !controller.stopped),
      local: Boolean(controller && !controller.stopped),
      intervalMs,
      lockTtlMs,
      deliveries: controller?.deliveries ?? 0,
      lastSeq: controller?.lastSeq ?? null,
      errors: controller?.errors ?? 0,
      startedAt: controller ? toIso(controller.startedAt) : null,
      distribution,
    }
  }

  async function simulate(matchId, action) {
    if (action === 'start') return start(matchId)
    if (action === 'stop') return stop(matchId)
    if (action === 'reset') return reset(matchId)
    throw new ApiError('action must be one of start, stop or reset.', {
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  }

  return {
    start,
    stop,
    reset,
    stopAll,
    getStatus,
    simulate,
    tickOnce,
    distribution,
    intervalMs,
    lockTtlMs,
  }
}

export const simulatorService = createSimulatorService()

export function simulateMatchAction(matchId, action) {
  return simulatorService.simulate(matchId, action)
}
