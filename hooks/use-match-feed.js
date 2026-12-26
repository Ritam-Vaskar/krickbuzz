'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/components/auth/auth-provider'
import { getMatchCentre } from '@/services/match-centre'
import { connectMatchSocket } from '@/services/match-socket'
import { loadOfflineMatchSnapshot, saveOfflineMatchSnapshot } from '@/services/offline-match-cache'

const LIVE_POLL_MS = 5000
const IDLE_POLL_MS = 15000
const RETRY_DELAYS_MS = [2000, 4000, 8000, 15000]
const OFFLINE_FAILURES = 3

export const CONNECTION_STATUS = {
  live: 'live',
  reconnecting: 'reconnecting',
  offline: 'offline',
}

/**
 * Polls the match-centre snapshot and tracks feed health.
 *
 * - live: last request succeeded; keeps polling.
 * - reconnecting: a request failed, retrying with backoff.
 * - offline: navigator reports offline, or three failures in a row.
 */
export function useMatchFeed({ matchId, initialSnapshot, onFriendRoomMessage }) {
  const { isAuthenticated, status: authStatus } = useAuth()
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [connection, setConnection] = useState(CONNECTION_STATUS.reconnecting)
  const [isCachedSnapshot, setIsCachedSnapshot] = useState(false)
  const [lastUpdatedAt, setLastUpdatedAt] = useState(initialSnapshot?.updatedAt || null)
  const statusRef = useRef(initialSnapshot?.match?.status || 'upcoming')
  const lastSeqRef = useRef(Number(initialSnapshot?.lastSeq) || 0)
  const retryRef = useRef(() => {})
  const onFriendRoomMessageRef = useRef(onFriendRoomMessage)
  onFriendRoomMessageRef.current = onFriendRoomMessage

  statusRef.current = snapshot?.match?.status || statusRef.current
  lastSeqRef.current = Math.max(lastSeqRef.current, Number(snapshot?.lastSeq) || 0)

  useEffect(() => {
    let cancelled = false
    let timer = null
    let controller = null
    let failures = 0
    let disconnectSocket = null
    let latestSuccessfulSync = 0

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    const restoreCachedSnapshot = async () => {
      try {
        const record = await loadOfflineMatchSnapshot(matchId)
        const cachedLastSeq = Number(record?.snapshot?.lastSeq) || 0
        const initialLastSeq = Number(initialSnapshot?.lastSeq) || 0
        const cachedUpdatedAt = new Date(record?.snapshot?.updatedAt || 0).getTime()
        const initialUpdatedAt = new Date(initialSnapshot?.updatedAt || 0).getTime()
        const useInitialSnapshot =
          Boolean(initialSnapshot?.match) &&
          (!record ||
            initialLastSeq > cachedLastSeq ||
            initialUpdatedAt > cachedUpdatedAt)
        const cachedSnapshot = useInitialSnapshot ? initialSnapshot : record?.snapshot
        if (cancelled || latestSuccessfulSync || !cachedSnapshot?.match) return false
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(cachedSnapshot.lastSeq) || 0)
        setSnapshot({
          ...cachedSnapshot,
          chat: [],
          prediction: null,
          leaderboard: [],
        })
        setLastUpdatedAt(
          useInitialSnapshot ? new Date().toISOString() : record?.savedAt || cachedSnapshot.updatedAt || null,
        )
        setIsCachedSnapshot(true)
        if (!record || useInitialSnapshot) persistSnapshot(cachedSnapshot)
        return true
      } catch (error) {
        console.warn('Unable to restore the saved public match scorecard.', error)
        return false
      }
    }

    const persistSnapshot = (value) => {
      void saveOfflineMatchSnapshot(matchId, value).catch((error) => {
        console.warn('Unable to save the public match scorecard for offline use.', error)
      })
    }

    const schedule = (delayMs) => {
      if (cancelled) return
      clearTimer()
      timer = setTimeout(run, delayMs)
    }

    const run = async () => {
      if (cancelled) return

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        failures = OFFLINE_FAILURES
        setConnection(CONNECTION_STATUS.offline)
        void restoreCachedSnapshot()
        schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1])
        return
      }

      controller = new AbortController()

      try {
        const { snapshot: next } = await getMatchCentre(matchId, { signal: controller.signal })
        if (cancelled) return
        latestSuccessfulSync = Date.now()
        failures = 0
        lastSeqRef.current = Math.max(lastSeqRef.current, Number(next?.lastSeq) || 0)
        setSnapshot((previous) => ({
          ...next,
          lastSeq: lastSeqRef.current,
          commentary: mergeCommentary(previous?.commentary, next?.commentary),
        }))
        persistSnapshot(next)
        setLastUpdatedAt(new Date().toISOString())
        setIsCachedSnapshot(false)
        setConnection(CONNECTION_STATUS.live)
        schedule(statusRef.current === 'live' ? LIVE_POLL_MS : IDLE_POLL_MS)
      } catch (error) {
        if (cancelled || controller?.signal?.aborted) return
        failures += 1
        void restoreCachedSnapshot()
        setConnection(failures >= OFFLINE_FAILURES ? CONNECTION_STATUS.offline : CONNECTION_STATUS.reconnecting)
        schedule(RETRY_DELAYS_MS[Math.min(failures - 1, RETRY_DELAYS_MS.length - 1)])
      }
    }

    const requestNow = () => {
      if (cancelled) return
      if (controller) controller.abort()
      clearTimer()
      schedule(0)
    }

    const handleOffline = () => {
      failures = OFFLINE_FAILURES
      setConnection(CONNECTION_STATUS.offline)
      void restoreCachedSnapshot()
      clearTimer()
      schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1])
    }

    const handleOnline = () => {
      failures = 0
      setConnection(CONNECTION_STATUS.reconnecting)
      requestNow()
    }

    if (isAuthenticated && authStatus === 'authenticated') {
      disconnectSocket = connectMatchSocket({
        matchId,
        getSince: () => lastSeqRef.current,
        onStatus: (status) => {
          if (!cancelled) {
            setConnection(status)
          }
        },
        onFrame: (frame) => {
          if (cancelled) return
          const data = frame?.data ?? frame

          if (frame?.type === 'ball' && Number.isInteger(data.seq) && data.seq > lastSeqRef.current) {
            lastSeqRef.current = data.seq
            setSnapshot((previous) => {
              const next = applyBallFrame(previous, data)
              persistSnapshot(next)
              return next
            })
            return
          }

          if (frame?.type === 'match.commentary' && Number.isInteger(data.seq)) {
            setSnapshot((previous) => {
              const next = applyCommentaryFrame(previous, data)
              persistSnapshot(next)
              return next
            })
            return
          }

          if (frame?.type === 'friend_room.message' && data?.roomId) {
            onFriendRoomMessageRef.current?.(data)
          }
        },
      })
    }

    retryRef.current = () => {
      failures = 0
      setConnection((current) => (current === CONNECTION_STATUS.live ? current : CONNECTION_STATUS.reconnecting))
      requestNow()
    }

    persistSnapshot(initialSnapshot)
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    schedule(0)

    return () => {
      cancelled = true
      clearTimer()
      if (controller) controller.abort()
      disconnectSocket?.()
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      retryRef.current = () => {}
    }
  }, [matchId, isAuthenticated, authStatus])

  const retry = useCallback(() => {
    retryRef.current()
  }, [])

  const updateSnapshot = useCallback((updater) => {
    setSnapshot((previous) => {
      if (typeof updater === 'function') return updater(previous)
      return { ...previous, ...updater }
    })
  }, [])

  return { snapshot, connection, lastUpdatedAt, isCachedSnapshot, retry, updateSnapshot }
}

function mergeCommentary(previous = [], next = []) {
  const bySeq = new Map()
  for (const item of previous) bySeq.set(item.seq, item)
  for (const item of next) {
    const existing = bySeq.get(item.seq)
    bySeq.set(
      item.seq,
      existing?.aiGenerated && !item.aiGenerated
        ? { ...item, ...existing }
        : { ...existing, ...item },
    )
  }
  return [...bySeq.values()].sort((a, b) => a.seq - b.seq)
}

function applyBallFrame(snapshot, frame) {
  const inningsId = frame.inningsId
  const scorecard = snapshot?.scorecard ?? []
  const innings = scorecard.find((card) => card.inningsId === inningsId)
  const previousRuns = Number(innings?.runs) || 0
  const previousWickets = Number(innings?.wickets) || 0
  const batter = frame.batter ?? 'the batter'
  const text = frame.isWicket
    ? `${frame.wicketDetails?.batterName ?? batter} is out.`
    : frame.runsOffBat === 4
      ? `Four by ${batter}.`
      : frame.runsOffBat === 6
        ? `Six by ${batter}.`
        : frame.totalRuns === 0
          ? `No run to ${batter}.`
          : `${frame.totalRuns} run${frame.totalRuns === 1 ? '' : 's'} recorded.`
  const item = {
    id: frame.ballId ?? `seq-${frame.seq}`,
    seq: frame.seq,
    inningsId,
    over: Number(frame.overNumber) + 1,
    ball: frame.ballNumber,
    overs: `${frame.overNumber}.${frame.ballNumber}`,
    label: frame.isWicket
      ? 'W'
      : frame.extraType === 'WIDE'
        ? `${frame.totalRuns}Wd`
        : frame.extraType === 'NO_BALL'
          ? `${frame.totalRuns}Nb`
          : String(frame.totalRuns),
    runs: frame.totalRuns,
    boundary: frame.runsOffBat === 4,
    six: frame.runsOffBat === 6,
    wicket: Boolean(frame.isWicket),
    text,
    scoreAfter: `${previousRuns + frame.totalRuns}/${previousWickets + Number(frame.isWicket)}`,
    batter,
    bowler: frame.bowler ?? '',
    at: frame.deliveredAt ?? frame.createdAt ?? new Date().toISOString(),
    aiGenerated: false,
  }
  const scorecardNext = innings
    ? scorecard.map((card) => card.inningsId === inningsId
      ? {
          ...card,
          runs: previousRuns + frame.totalRuns,
          total: previousRuns + frame.totalRuns,
          wickets: previousWickets + Number(frame.isWicket),
        }
      : card)
    : scorecard

  return {
    ...snapshot,
    lastSeq: frame.seq,
    scorecard: scorecardNext,
    commentary: mergeCommentary(snapshot?.commentary, [item]),
    match: {
      ...snapshot.match,
      innings: scorecardNext,
      live: snapshot.match?.live
        ? {
            ...snapshot.match.live,
            recentBalls: [...(snapshot.match.live.recentBalls ?? []), item].slice(-6),
          }
        : snapshot.match?.live,
    },
  }
}

function applyCommentaryFrame(snapshot, data) {
  const commentary = snapshot?.commentary ?? []
  const existing = commentary.some((item) => item.seq === data.seq)
  const updated = existing
    ? commentary.map((item) =>
        item.seq === data.seq
          ? { ...item, text: data.text, aiGenerated: data.aiGenerated === true, fallbackUsed: data.fallbackUsed }
          : item,
      )
    : [
        ...commentary,
        {
          id: `seq-${data.seq}`,
          seq: data.seq,
          inningsId: data.inningsId,
          text: data.text,
          aiGenerated: data.aiGenerated === true,
          fallbackUsed: data.fallbackUsed,
        },
      ]
  return { ...snapshot, commentary: updated.sort((a, b) => a.seq - b.seq) }
}
