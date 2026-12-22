import './setup-env.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_DISTRIBUTION,
  normalizeDistribution,
  outcomeToDelivery,
  parseDistributionConfig,
  pickOutcome,
} from '../src/simulator/distribution.js'
import { generateDelivery, reconstructInningsState } from '../src/simulator/engine.js'
import { createRedisLeaseLock } from '../src/simulator/leaseLock.js'
import { getBowlers, getRoster } from '../src/simulator/rosters.js'
import {
  formatOvers,
  isInningsComplete,
  isLegalDelivery,
  resolveMatchResult,
} from '../src/simulator/rules.js'
import {
  SIMULATOR_MATCH_ID,
  simulatorControlKey,
  simulatorLockKey,
} from '../src/simulator/constants.js'
import {
  createSimulatorService,
  simulatorEventId,
} from '../src/services/simulator.service.js'

const DEMO_HOME = { id: 'home', code: 'KBS', name: 'Krikbuzz Strikers', shortName: 'Strikers' }
const DEMO_AWAY = { id: 'away', code: 'KBB', name: 'Krikbuzz Blasters', shortName: 'Blasters' }

function fixedDistribution(outcome, weight = 100) {
  const values = {}
  for (const key of Object.keys(DEFAULT_DISTRIBUTION)) values[key] = key === outcome ? weight : 0
  return normalizeDistribution(values)
}

function makeMatch({ oversPerInnings = 1, lastBallSeq = 0, status = 'LIVE' } = {}) {
  return {
    id: SIMULATOR_MATCH_ID,
    status,
    source: 'SIMULATOR',
    oversPerInnings,
    lastBallSeq,
    currentInningsNumber: 1,
    revision: 0,
    homeTeamId: DEMO_HOME.id,
    awayTeamId: DEMO_AWAY.id,
    homeTeam: DEMO_HOME,
    awayTeam: DEMO_AWAY,
    tossDecision: 'BAT',
  }
}

function makeInnings({ id = 'inn_1', inningsNumber = 1, battingTeamId = 'home', bowlingTeamId = 'away', ...overrides } = {}) {
  return {
    id,
    matchId: SIMULATOR_MATCH_ID,
    inningsNumber,
    status: 'IN_PROGRESS',
    battingTeamId,
    bowlingTeamId,
    battingTeam: battingTeamId === 'home' ? DEMO_HOME : DEMO_AWAY,
    bowlingTeam: bowlingTeamId === 'home' ? DEMO_HOME : DEMO_AWAY,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extrasTotal: 0,
    extrasByes: 0,
    extrasLegByes: 0,
    extrasWides: 0,
    extrasNoBalls: 0,
    extrasPenalty: 0,
    target: null,
    revision: 0,
    lastBallSeq: 0,
    balls: [],
    ...overrides,
  }
}

function createFakeRedis() {
  const entries = new Map()
  const now = () => Date.now()

  function purge(key) {
    const entry = entries.get(key)
    if (entry && entry.expiresAt !== null && entry.expiresAt <= now()) entries.delete(key)
  }

  return {
    entries,
    async set(key, value, ...args) {
      let px = null
      let nx = false
      for (let index = 0; index < args.length; index += 1) {
        const arg = String(args[index]).toUpperCase()
        if (arg === 'PX') {
          px = Number(args[index + 1])
          index += 1
        } else if (arg === 'EX') {
          px = Number(args[index + 1]) * 1000
          index += 1
        } else if (arg === 'NX') {
          nx = true
        }
      }
      purge(key)
      if (nx && entries.has(key)) return null
      entries.set(key, { value: String(value), expiresAt: px === null ? null : now() + px })
      return 'OK'
    },
    async get(key) {
      purge(key)
      return entries.has(key) ? entries.get(key).value : null
    },
    async exists(key) {
      purge(key)
      return entries.has(key) ? 1 : 0
    },
    async del(key) {
      purge(key)
      return entries.delete(key) ? 1 : 0
    },
    async eval(script, numkeys, key, token, arg) {
      purge(key)
      const entry = entries.get(key)
      if (!entry) return 0
      if (String(script).includes('pexpire')) {
        if (entry.value !== token) return 0
        entry.expiresAt = now() + Number(arg)
        return 1
      }
      if (String(script).includes('del')) {
        if (entry.value !== token) return 0
        entries.delete(key)
        return 1
      }
      return 0
    },
  }
}

function createMemoryStore({ oversPerInnings = 20 } = {}) {
  const state = {
    match: {
      ...makeMatch({ oversPerInnings }),
      winnerTeamId: null,
      resultSummary: null,
      endedAt: null,
    },
    innings: [makeInnings()],
    balls: [],
    snapshots: [],
    eventIds: new Map(),
    persistedInputs: [],
    orderLog: [],
    ensureCalls: 0,
    resetCalls: 0,
    nextInningsId: 2,
  }

  function currentInningsById(inningsId) {
    return state.innings.find((innings) => innings.id === inningsId)
  }

  function matchSnapshot() {
    return {
      ...state.match,
      innings: state.innings.map((innings) => ({
        ...innings,
        balls: state.balls
          .filter((ball) => ball.inningsId === innings.id)
          .sort((left, right) => left.seq - right.seq),
      })),
    }
  }

  async function ensureMatch(matchId) {
    state.ensureCalls += 1
    if (matchId !== SIMULATOR_MATCH_ID) {
      const error = new Error('Match not found.')
      error.code = 'MATCH_NOT_FOUND'
      throw error
    }
    return { ...state.match }
  }

  async function loadMatch(matchId) {
    if (matchId !== SIMULATOR_MATCH_ID) return null
    return matchSnapshot()
  }

  async function recordDelivery(input) {
    if (input.eventId && state.eventIds.has(input.eventId)) {
      const existing = state.eventIds.get(input.eventId)
      return {
        idempotent: true,
        ball: existing.ball,
        wicket: existing.wicket,
        snapshot: existing.snapshot,
        innings: currentInningsById(existing.ball.inningsId),
        match: { ...state.match },
        completion: null,
      }
    }

    const innings = currentInningsById(input.inningsId)
    if (!innings) {
      const error = new Error('Innings not found for this match.')
      error.code = 'INNINGS_NOT_FOUND'
      throw error
    }
    if (innings.status !== 'IN_PROGRESS') {
      const error = new Error('Innings is already completed.')
      error.code = 'INNINGS_COMPLETED'
      throw error
    }

    const seq = state.match.lastBallSeq + 1
    const overNumber = Math.floor(innings.legalBalls / 6)
    const ballNumber = (innings.legalBalls % 6) + 1
    const legal = isLegalDelivery(input.extraType ?? null)
    const totalRuns = input.runsOffBat + input.extras
    const deliveredAt = input.deliveredAt ?? new Date()

    const ball = {
      id: `ball_${seq}`,
      matchId: input.matchId,
      inningsId: innings.id,
      innings: { inningsNumber: innings.inningsNumber },
      seq,
      overNumber,
      ballNumber,
      batterName: input.batterName,
      bowlerName: input.bowlerName,
      nonStrikerName: input.nonStrikerName,
      runsOffBat: input.runsOffBat,
      extras: input.extras,
      extraType: input.extraType ?? null,
      totalRuns,
      isWicket: input.isWicket === true,
      legalDelivery: legal,
      deliveredAt,
      createdAt: deliveredAt,
      wicket: input.isWicket
        ? {
            batterName: input.wicket?.batterName ?? input.batterName,
            bowlerName: input.wicket?.bowlerName ?? input.bowlerName,
            dismissalType: input.wicket?.dismissalType ?? 'BOWLED',
            fielderName: input.wicket?.fielderName ?? null,
            dismissedBatterRuns: input.wicket?.dismissedBatterRuns ?? 0,
            dismissedBatterBalls: input.wicket?.dismissedBatterBalls ?? 1,
            description: input.wicket?.description ?? null,
          }
        : null,
    }

    state.persistedInputs.push({ ...input, seq })
    state.orderLog.push({ type: 'persist', seq, at: Date.now() })

    innings.runs += totalRuns
    innings.wickets += ball.isWicket ? 1 : 0
    innings.legalBalls += legal ? 1 : 0
    innings.extrasTotal += input.extras
    if (input.extraType === 'WIDE') innings.extrasWides += input.extras
    if (input.extraType === 'NO_BALL') innings.extrasNoBalls += input.extras
    innings.revision += 1
    innings.lastBallSeq = seq
    state.match.lastBallSeq = seq
    state.match.revision += 1
    state.match.currentInningsNumber = innings.inningsNumber
    state.balls.push(ball)

    const runRate = innings.legalBalls > 0 ? ((innings.runs * 6) / innings.legalBalls).toFixed(2) : '0.00'
    const snapshot = {
      id: `snap_${innings.inningsNumber}_${innings.revision}`,
      matchId: input.matchId,
      inningsId: innings.id,
      revision: innings.revision,
      lastBallSeq: seq,
      lastBallId: ball.id,
      runs: innings.runs,
      wickets: innings.wickets,
      legalBalls: innings.legalBalls,
      extrasTotal: innings.extrasTotal,
      runRate,
      target: innings.target,
      requiredRunRate: null,
      createdAt: deliveredAt,
    }
    state.snapshots.push(snapshot)

    let completion = null
    if (
      input.autoProgress &&
      isInningsComplete({
        runs: innings.runs,
        wickets: innings.wickets,
        legalBalls: innings.legalBalls,
        target: innings.target,
        oversPerInnings: state.match.oversPerInnings,
      })
    ) {
      innings.status = 'COMPLETED'
      innings.completedAt = new Date()
      if (innings.inningsNumber === 1) {
        const nextInnings = makeInnings({
          id: `inn_${state.nextInningsId}`,
          inningsNumber: 2,
          battingTeamId: innings.bowlingTeamId,
          bowlingTeamId: innings.battingTeamId,
          target: innings.runs + 1,
        })
        state.nextInningsId += 1
        state.innings.push(nextInnings)
        state.match.currentInningsNumber = 2
        completion = {
          inningsCompleted: true,
          matchCompleted: false,
          inningsNumber: 1,
          completedInningsId: innings.id,
          nextInningsId: nextInnings.id,
          nextInningsNumber: 2,
          target: nextInnings.target,
        }
      } else {
        const result = resolveMatchResult({
          firstInningsRuns: (innings.target ?? innings.runs + 1) - 1,
          secondInningsRuns: innings.runs,
          secondInningsWickets: innings.wickets,
          secondBattingTeamId: innings.battingTeamId,
          secondBowlingTeamId: innings.bowlingTeamId,
        })
        const resultSummary =
          result.marginType === 'tie'
            ? 'Match tied'
            : result.marginType === 'wickets'
              ? `Won by ${result.margin} wickets`
              : `Won by ${result.margin} runs`
        state.match.status = 'COMPLETED'
        state.match.winnerTeamId = result.winnerTeamId
        state.match.resultSummary = resultSummary
        state.match.endedAt = new Date()
        completion = {
          inningsCompleted: true,
          matchCompleted: true,
          inningsNumber: 2,
          completedInningsId: innings.id,
          winnerTeamId: result.winnerTeamId,
          resultSummary,
        }
      }
    }

    const stored = {
      ball,
      wicket: ball.wicket ? { ...ball.wicket, ballId: ball.id } : null,
      snapshot,
    }
    if (input.eventId) state.eventIds.set(input.eventId, stored)

    return {
      idempotent: false,
      ball,
      wicket: stored.wicket,
      innings: { ...innings },
      match: { ...state.match },
      snapshot,
      completion,
    }
  }

  async function resetMatch(matchId) {
    if (matchId !== SIMULATOR_MATCH_ID) {
      const error = new Error('Match not found.')
      error.code = 'MATCH_NOT_FOUND'
      throw error
    }
    state.resetCalls += 1
    const summary = {
      balls: state.balls.length,
      wickets: 0,
      snapshots: state.snapshots.length,
      commentary: state.balls.length,
      events: state.balls.length,
      predictions: 0,
      innings: state.innings.length,
      outbox: state.balls.length,
    }
    state.balls = []
    state.snapshots = []
    state.eventIds = new Map()
    state.innings = [makeInnings()]
    state.nextInningsId = 2
    state.match = {
      ...state.match,
      status: 'LIVE',
      currentInningsNumber: 1,
      lastBallSeq: 0,
      revision: 0,
      winnerTeamId: null,
      resultSummary: null,
      endedAt: null,
    }
    state.orderLog.push({ type: 'reset', at: Date.now() })
    return summary
  }

  return {
    state,
    ensureMatch,
    loadMatch,
    recordDelivery,
    resetMatch,
  }
}

function createBroadcastRecorder(store) {
  const events = []
  const broadcasts = []

  async function broadcast({ room, frame }) {
    const data = frame.data
    events.push({ room, type: frame.type, data })
    if (data?.kind === 'ball') {
      const exists = store ? store.state.balls.some((ball) => ball.seq === data.seq) : null
      broadcasts.push({ ...data, persistedBeforeBroadcast: exists })
      if (store) store.state.orderLog.push({ type: 'broadcast', seq: data.seq, at: Date.now() })
    }
  }

  return { broadcast, events, broadcasts }
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

// ---------------------------------------------------------------------------
// Legal-ball calculation
// ---------------------------------------------------------------------------

test('legal-ball calculation does not count wides or no-balls', () => {
  assert.equal(isLegalDelivery(null), true)
  assert.equal(isLegalDelivery('BYE'), true)
  assert.equal(isLegalDelivery('LEG_BYE'), true)
  assert.equal(isLegalDelivery('PENALTY'), true)
  assert.equal(isLegalDelivery('WIDE'), false)
  assert.equal(isLegalDelivery('NO_BALL'), false)

  assert.equal(outcomeToDelivery('wide').legalDelivery, false)
  assert.equal(outcomeToDelivery('noBall').legalDelivery, false)
  assert.equal(outcomeToDelivery('single').legalDelivery, true)
  assert.equal(outcomeToDelivery('wicket').isWicket, true)
  assert.equal(formatOvers(0), '0.0')
  assert.equal(formatOvers(6), '1.0')
  assert.equal(formatOvers(17), '2.5')

  const match = makeMatch()
  const roster = getRoster(DEMO_HOME, 'home')
  const awayBowlers = getBowlers(getRoster(DEMO_AWAY, 'away'))
  const balls = []
  let lastSeq = 0

  for (const outcome of ['wide', 'noBall', 'dot', 'single', 'wide']) {
    const generated = generateDelivery({
      match: { ...match, lastBallSeq: lastSeq },
      innings: { ...makeInnings(), legalBalls: balls.filter((ball) => ball.legalDelivery).length, balls },
      distribution: fixedDistribution(outcome),
      rng: () => 0.5,
      deliveredAt: new Date(),
    })
    lastSeq = generated.expectedSeq
    balls.push(generated.delivery)
  }

  assert.deepEqual(
    balls.map((ball) => ball.legalDelivery),
    [false, false, true, true, false],
  )
  assert.deepEqual(
    balls.map((ball) => ball.extraType),
    ['WIDE', 'NO_BALL', null, null, 'WIDE'],
  )
  assert.deepEqual(
    balls.map((ball) => `${ball.overNumber}.${ball.ballNumber}`),
    ['0.1', '0.1', '0.1', '0.2', '0.3'],
  )

  const state = reconstructInningsState({ balls, roster })
  assert.equal(state.legalBalls, 2)
  assert.equal(state.runs, 4)
  assert.equal(state.overNumber, 0)
  assert.equal(state.ballNumber, 3)
  assert.equal(state.striker, roster[1])
  assert.equal(state.nonStriker, roster[0])

  const overBalls = []
  let seq = 0
  for (let index = 0; index < 6; index += 1) {
    const generated = generateDelivery({
      match: { ...match, lastBallSeq: seq },
      innings: { ...makeInnings(), legalBalls: index, balls: overBalls },
      distribution: fixedDistribution('dot'),
      rng: () => 0.5,
      deliveredAt: new Date(),
    })
    seq = generated.expectedSeq
    overBalls.push(generated.delivery)
  }
  const afterOver = reconstructInningsState({ balls: overBalls, roster, bowlers: awayBowlers })
  assert.equal(afterOver.legalBalls, 6)
  assert.equal(afterOver.overNumber, 1)
  assert.equal(afterOver.ballNumber, 1)
  assert.equal(afterOver.striker, roster[1])
  assert.equal(afterOver.nonStriker, roster[0])
  assert.equal(afterOver.bowlerName, awayBowlers[1])

  const nextOverBall = generateDelivery({
    match: { ...match, lastBallSeq: seq },
    innings: { ...makeInnings(), legalBalls: 6, balls: overBalls },
    distribution: fixedDistribution('single'),
    rng: () => 0.5,
    deliveredAt: new Date(),
  })
  assert.equal(nextOverBall.delivery.overNumber, 1)
  assert.equal(nextOverBall.delivery.ballNumber, 1)
  assert.equal(nextOverBall.delivery.batterName, roster[1])
  assert.equal(nextOverBall.delivery.bowlerName, awayBowlers[1])
})

test('simulator service persists wides and no-balls without advancing legal balls', async () => {
  const store = createMemoryStore({ oversPerInnings: 1 })
  const redis = createFakeRedis()
  const recorder = createBroadcastRecorder(store)
  const service = createSimulatorService({
    store,
    redis,
    broadcast: recorder.broadcast,
    intervalMs: 50,
    lockTtlMs: 600,
    distribution: fixedDistribution('wide'),
    rng: () => 0.5,
  })

  for (let index = 0; index < 8; index += 1) {
    const result = await service.tickOnce(SIMULATOR_MATCH_ID)
    assert.equal(result.delivered, true)
    assert.equal(result.completion, null)
  }

  const innings = store.state.innings[0]
  assert.equal(innings.legalBalls, 0)
  assert.equal(innings.runs, 8)
  assert.equal(innings.extrasWides, 8)
  assert.equal(innings.status, 'IN_PROGRESS')
  assert.equal(store.state.match.status, 'LIVE')
  assert.deepEqual(
    store.state.balls.map((ball) => `${ball.overNumber}.${ball.ballNumber}`),
    ['0.1', '0.1', '0.1', '0.1', '0.1', '0.1', '0.1', '0.1'],
  )
  assert.equal(store.state.balls.every((ball) => ball.legalDelivery === false), true)
})

// ---------------------------------------------------------------------------
// Innings progression
// ---------------------------------------------------------------------------

test('innings progression completes on overs, all out and a successful chase', () => {
  assert.equal(isInningsComplete({ runs: 10, wickets: 2, legalBalls: 5, oversPerInnings: 1 }), false)
  assert.equal(isInningsComplete({ runs: 10, wickets: 2, legalBalls: 6, oversPerInnings: 1 }), true)
  assert.equal(isInningsComplete({ runs: 50, wickets: 9, legalBalls: 30, oversPerInnings: 20 }), false)
  assert.equal(isInningsComplete({ runs: 50, wickets: 10, legalBalls: 30, oversPerInnings: 20 }), true)
  assert.equal(
    isInningsComplete({ runs: 49, wickets: 4, legalBalls: 30, oversPerInnings: 20, target: 50 }),
    false,
  )
  assert.equal(
    isInningsComplete({ runs: 50, wickets: 4, legalBalls: 30, oversPerInnings: 20, target: 50 }),
    true,
  )

  const chase = resolveMatchResult({
    firstInningsRuns: 160,
    secondInningsRuns: 161,
    secondInningsWickets: 4,
    secondBattingTeamId: 'away',
    secondBowlingTeamId: 'home',
  })
  assert.deepEqual(chase, { winnerTeamId: 'away', marginType: 'wickets', margin: 6 })

  const defend = resolveMatchResult({
    firstInningsRuns: 160,
    secondInningsRuns: 150,
    secondInningsWickets: 10,
    secondBattingTeamId: 'away',
    secondBowlingTeamId: 'home',
  })
  assert.deepEqual(defend, { winnerTeamId: 'home', marginType: 'runs', margin: 10 })

  const tie = resolveMatchResult({
    firstInningsRuns: 160,
    secondInningsRuns: 160,
    secondInningsWickets: 8,
    secondBattingTeamId: 'away',
    secondBowlingTeamId: 'home',
  })
  assert.deepEqual(tie, { winnerTeamId: null, marginType: 'tie', margin: 0 })
})

test('wicket outcomes rotate the next batter in and finish the innings at ten wickets', () => {
  const match = makeMatch({ oversPerInnings: 20 })
  const roster = getRoster(DEMO_HOME, 'home')
  const expectedBatters = [0, 2, 3, 4, 5, 6, 1, 8, 9].map((index) => roster[index])
  const expectedNonStrikers = [1, 1, 1, 1, 1, 1, 7, 7, 7].map((index) => roster[index])
  const balls = []
  let lastSeq = 0

  for (let index = 0; index < 9; index += 1) {
    const generated = generateDelivery({
      match: { ...match, lastBallSeq: lastSeq },
      innings: { ...makeInnings(), legalBalls: index, wickets: index, balls },
      distribution: fixedDistribution('wicket'),
      rng: () => 0.5,
      deliveredAt: new Date(),
    })
    lastSeq = generated.expectedSeq
    balls.push(generated.delivery)
    assert.equal(generated.delivery.isWicket, true)
    assert.equal(generated.delivery.batterName, expectedBatters[index])
    assert.equal(generated.delivery.nonStrikerName, expectedNonStrikers[index])
  }

  const state = reconstructInningsState({ balls, roster })
  assert.equal(state.wickets, 9)
  assert.equal(state.legalBalls, 9)
  assert.equal(state.striker, roster[10])
  assert.equal(state.nonStriker, roster[7])
  assert.equal(state.batterStats.get(roster[0]).out, true)
  assert.equal(state.batterStats.get(roster[8]).out, true)

  const tenth = generateDelivery({
    match: { ...match, lastBallSeq: lastSeq },
    innings: { ...makeInnings(), legalBalls: 9, wickets: 9, balls },
    distribution: fixedDistribution('wicket'),
    rng: () => 0.5,
    deliveredAt: new Date(),
  })
  balls.push(tenth.delivery)
  const allOut = reconstructInningsState({ balls, roster })
  assert.equal(allOut.wickets, 10)
  assert.equal(allOut.striker, null)
  assert.equal(
    isInningsComplete({ runs: 0, wickets: 10, legalBalls: 10, oversPerInnings: 20 }),
    true,
  )
})

test('service advances to the second innings and auto-resets the demo match on completion', async () => {
  const store = createMemoryStore({ oversPerInnings: 1 })
  const redis = createFakeRedis()
  const recorder = createBroadcastRecorder(store)
  const service = createSimulatorService({
    store,
    redis,
    broadcast: recorder.broadcast,
    intervalMs: 50,
    lockTtlMs: 600,
    distribution: fixedDistribution('dot'),
    rng: () => 0.5,
  })

  for (let index = 0; index < 5; index += 1) {
    const result = await service.tickOnce(SIMULATOR_MATCH_ID)
    assert.equal(result.delivered, true)
    assert.equal(result.completion, null)
  }

  const sixth = await service.tickOnce(SIMULATOR_MATCH_ID)
  assert.equal(sixth.delivered, true)
  assert.equal(sixth.completion.inningsCompleted, true)
  assert.equal(sixth.completion.matchCompleted, false)
  assert.equal(sixth.completion.target, 1)
  assert.equal(store.state.innings.length, 2)
  assert.equal(store.state.innings[0].status, 'COMPLETED')
  assert.equal(store.state.innings[1].status, 'IN_PROGRESS')
  assert.equal(store.state.innings[1].battingTeamId, 'away')
  assert.equal(store.state.innings[1].target, 1)
  assert.equal(store.state.match.currentInningsNumber, 2)

  let secondInningsCompletion = null
  for (let index = 0; index < 6; index += 1) {
    const result = await service.tickOnce(SIMULATOR_MATCH_ID)
    assert.equal(result.delivered, true)
    if (result.completion) secondInningsCompletion = result.completion
  }
  assert.equal(secondInningsCompletion.inningsCompleted, true)
  assert.equal(secondInningsCompletion.matchCompleted, true)
  assert.equal(store.state.match.status, 'COMPLETED')
  assert.equal(secondInningsCompletion.resultSummary, 'Match tied')

  const resetTick = await service.tickOnce(SIMULATOR_MATCH_ID)
  assert.equal(resetTick.delivered, false)
  assert.equal(resetTick.reset, true)
  assert.equal(store.state.resetCalls, 1)
  assert.equal(store.state.match.status, 'LIVE')
  assert.equal(store.state.match.lastBallSeq, 0)
  assert.equal(store.state.innings.length, 1)
  assert.equal(store.state.innings[0].legalBalls, 0)

  const resumed = await service.tickOnce(SIMULATOR_MATCH_ID)
  assert.equal(resumed.delivered, true)
  assert.equal(resumed.seq, 1)

  const kinds = recorder.events.map((event) => event.data?.kind)
  assert.ok(kinds.includes('innings.completed'))
  assert.ok(kinds.includes('match.reset'))
})

// ---------------------------------------------------------------------------
// Sequence uniqueness and persistence ordering
// ---------------------------------------------------------------------------

test('sequence numbers stay strictly increasing and unique before broadcasting', async () => {
  const store = createMemoryStore({ oversPerInnings: 20 })
  const redis = createFakeRedis()
  const recorder = createBroadcastRecorder(store)
  const service = createSimulatorService({
    store,
    redis,
    broadcast: recorder.broadcast,
    intervalMs: 20,
    lockTtlMs: 600,
    distribution: fixedDistribution('dot'),
    rng: () => 0.5,
  })

  const started = await service.start(SIMULATOR_MATCH_ID)
  assert.equal(started.started, true)

  const deadline = Date.now() + 1500
  while (recorder.broadcasts.length < 8 && Date.now() < deadline) {
    await delay(15)
  }
  await service.stop(SIMULATOR_MATCH_ID)

  assert.ok(store.state.balls.length >= 8)
  const seqs = store.state.balls.map((ball) => ball.seq)
  assert.deepEqual(seqs, Array.from({ length: seqs.length }, (_, index) => index + 1))
  assert.equal(new Set(seqs).size, seqs.length)

  const eventIds = store.state.persistedInputs.map((input) => input.eventId)
  assert.equal(new Set(eventIds).size, eventIds.length)
  for (const input of store.state.persistedInputs) {
    assert.equal(input.eventId, simulatorEventId(SIMULATOR_MATCH_ID, input.seq))
    assert.equal(input.source, 'SIMULATOR')
    assert.equal(input.autoProgress, true)
    assert.ok(input.batterName && input.bowlerName)
    assert.ok(typeof input.commentaryText === 'string' && input.commentaryText.length > 0)
  }

  const broadcastSeqs = recorder.broadcasts.map((broadcast) => broadcast.seq)
  assert.equal(new Set(broadcastSeqs).size, broadcastSeqs.length)
  assert.deepEqual(broadcastSeqs, [...broadcastSeqs].sort((left, right) => left - right))

  for (const broadcast of recorder.broadcasts) {
    assert.equal(broadcast.persistedBeforeBroadcast, true)
    const persistIndex = store.state.orderLog.findIndex(
      (entry) => entry.type === 'persist' && entry.seq === broadcast.seq,
    )
    const broadcastIndex = store.state.orderLog.findIndex(
      (entry) => entry.type === 'broadcast' && entry.seq === broadcast.seq,
    )
    assert.ok(persistIndex >= 0, `delivery ${broadcast.seq} was persisted`)
    assert.ok(broadcastIndex > persistIndex, `delivery ${broadcast.seq} was persisted before broadcast`)
  }
})

test('idempotent duplicate persistence does not broadcast twice', async () => {
  const store = createMemoryStore({ oversPerInnings: 20 })
  const redis = createFakeRedis()
  const recorder = createBroadcastRecorder(store)
  const service = createSimulatorService({
    store,
    redis,
    broadcast: recorder.broadcast,
    intervalMs: 50,
    lockTtlMs: 600,
    distribution: fixedDistribution('dot'),
    rng: () => 0.5,
  })

  const first = await service.tickOnce(SIMULATOR_MATCH_ID)
  assert.equal(first.delivered, true)
  assert.equal(recorder.broadcasts.length, 1)

  const replayInput = { ...store.state.persistedInputs[0] }
  const replayed = await store.recordDelivery(replayInput)
  assert.equal(replayed.idempotent, true)
  assert.equal(recorder.broadcasts.length, 1)

  // Reset the persisted match sequence so the next generated delivery reuses
  // seq 1 and the same deterministic eventId; the service must skip broadcast.
  store.state.match.lastBallSeq = 0
  const duplicate = await service.tickOnce(SIMULATOR_MATCH_ID)
  assert.equal(duplicate.delivered, false)
  assert.equal(duplicate.duplicate, true)
  assert.equal(recorder.broadcasts.length, 1)
})

// ---------------------------------------------------------------------------
// Duplicate-start protection and lease renewal
// ---------------------------------------------------------------------------

test('duplicate simulator starts are blocked by the Redis lease across instances', async () => {
  const store = createMemoryStore({ oversPerInnings: 20 })
  const redis = createFakeRedis()
  const recorderA = createBroadcastRecorder(store)
  const recorderB = createBroadcastRecorder(store)
  const options = {
    store,
    redis,
    intervalMs: 25,
    lockTtlMs: 600,
    distribution: fixedDistribution('dot'),
    rng: () => 0.5,
  }
  const serviceA = createSimulatorService({ ...options, broadcast: recorderA.broadcast })
  const serviceB = createSimulatorService({ ...options, broadcast: recorderB.broadcast })

  const [resultA, resultB] = await Promise.all([
    serviceA.start(SIMULATOR_MATCH_ID),
    serviceB.start(SIMULATOR_MATCH_ID),
  ])

  const starters = [resultA, resultB].filter((result) => result.started)
  const blocked = [resultA, resultB].filter((result) => result.alreadyRunning)
  assert.equal(starters.length, 1)
  assert.equal(blocked.length, 1)
  assert.equal(redis.entries.has(simulatorLockKey(SIMULATOR_MATCH_ID)), true)

  const againA = await serviceA.start(SIMULATOR_MATCH_ID)
  const againB = await serviceB.start(SIMULATOR_MATCH_ID)
  assert.equal(againA.alreadyRunning, true)
  assert.equal(againB.alreadyRunning, true)

  await delay(100)
  const activeRecorder = resultA.started ? recorderA : recorderB
  const idleRecorder = resultA.started ? recorderB : recorderA
  assert.ok(activeRecorder.broadcasts.length > 0)
  assert.equal(idleRecorder.broadcasts.length, 0)

  const activeService = resultA.started ? serviceA : serviceB
  const otherService = resultA.started ? serviceB : serviceA
  const stopped = await activeService.stop(SIMULATOR_MATCH_ID)
  assert.equal(stopped.wasRunning, true)
  assert.equal(redis.entries.has(simulatorLockKey(SIMULATOR_MATCH_ID)), false)
  assert.equal((await activeService.getStatus(SIMULATOR_MATCH_ID)).running, false)
  assert.equal((await otherService.getStatus(SIMULATOR_MATCH_ID)).running, false)

  const restart = await otherService.start(SIMULATOR_MATCH_ID)
  assert.equal(restart.started, true)
  await otherService.stop(SIMULATOR_MATCH_ID)
  assert.equal(redis.entries.has(simulatorLockKey(SIMULATOR_MATCH_ID)), false)
})

test('Redis lease lock renews its TTL and only the owner can renew or release', async () => {
  const redis = createFakeRedis()
  const key = 'lock:lease-test'
  let lostReason = null
  const owner = createRedisLeaseLock({
    redis,
    key,
    ttlMs: 90,
    renewalIntervalMs: 25,
    token: 'owner-token',
    onLockLost: (reason) => {
      lostReason = reason
    },
  })
  const rival = createRedisLeaseLock({
    redis,
    key,
    ttlMs: 90,
    renewalIntervalMs: 25,
    token: 'rival-token',
  })

  assert.equal(await owner.isHeld(), false)
  assert.equal(await owner.acquire(), true)
  assert.equal(await owner.acquire(), true)
  assert.equal(await rival.acquire(), false)
  assert.equal(await owner.verify(), true)

  const initialExpiry = redis.entries.get(key).expiresAt
  await delay(140)
  assert.equal(redis.entries.has(key), true, 'lease remains held while renewal ticks')
  assert.ok(redis.entries.get(key).expiresAt > initialExpiry, 'lease TTL was extended')
  assert.equal(await owner.verify(), true)

  assert.equal(await rival.release(), false)
  assert.equal(redis.entries.has(key), true, 'non-owner cannot release the lease')

  assert.equal(await owner.release(), true)
  assert.equal(redis.entries.has(key), false)
  assert.equal(await owner.verify(), false)

  const stolenKey = 'lock:stolen-test'
  const victim = createRedisLeaseLock({
    redis,
    key: stolenKey,
    ttlMs: 5000,
    renewalIntervalMs: 1000,
    token: 'victim-token',
    onLockLost: (reason) => {
      lostReason = reason
    },
  })
  assert.equal(await victim.acquire(), true)
  await redis.del(stolenKey)
  assert.equal(await victim.renew(), false)
  assert.equal(lostReason, 'lease-not-owned')
})

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('distribution is configurable and rejects invalid overrides', () => {
  const tuned = normalizeDistribution({ four: 20, dot: 30 })
  assert.equal(tuned.four, 20)
  assert.equal(tuned.dot, 30)
  assert.equal(tuned.six, DEFAULT_DISTRIBUTION.six)

  const onlySixes = parseDistributionConfig(
    JSON.stringify({
      dot: 0,
      single: 0,
      two: 0,
      four: 0,
      six: 1,
      wide: 0,
      noBall: 0,
      wicket: 0,
    }),
  )
  assert.equal(pickOutcome(onlySixes, () => 0.5), 'six')
  assert.equal(pickOutcome(DEFAULT_DISTRIBUTION, () => 0), 'dot')

  assert.throws(() => normalizeDistribution({ bogus: 1 }), TypeError)
  assert.throws(() => normalizeDistribution({ dot: -1 }), TypeError)
  assert.throws(() => normalizeDistribution({ dot: 0, single: 0, two: 0, four: 0, six: 0, wide: 0, noBall: 0, wicket: 0 }), RangeError)
  assert.throws(() => parseDistributionConfig('{not json'), TypeError)
  assert.throws(() => parseDistributionConfig('[]'), TypeError)

  assert.throws(
    () =>
      createSimulatorService({
        store: createMemoryStore(),
        redis: createFakeRedis(),
        intervalMs: 3001,
      }),
    RangeError,
  )

  const redis = createFakeRedis()
  assert.equal(simulatorControlKey(SIMULATOR_MATCH_ID), 'krikbuzz:simulator:demo:control')
  assert.equal(simulatorLockKey(SIMULATOR_MATCH_ID), 'krikbuzz:simulator:demo:lock')
  assert.equal(redis.entries.size, 0)
})
