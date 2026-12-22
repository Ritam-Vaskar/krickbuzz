'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { getMatchCentre } from '@/services/match-centre'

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
export function useMatchFeed({ matchId, initialSnapshot }) {
  const [snapshot, setSnapshot] = useState(initialSnapshot)
  const [connection, setConnection] = useState(CONNECTION_STATUS.live)
  const [lastUpdatedAt, setLastUpdatedAt] = useState(initialSnapshot?.updatedAt || null)
  const statusRef = useRef(initialSnapshot?.match?.status || 'upcoming')
  const retryRef = useRef(() => {})

  statusRef.current = snapshot?.match?.status || statusRef.current

  useEffect(() => {
    let cancelled = false
    let timer = null
    let controller = null
    let failures = 0

    const clearTimer = () => {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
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
        schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1])
        return
      }

      controller = new AbortController()

      try {
        const { snapshot: next } = await getMatchCentre(matchId, { signal: controller.signal })
        if (cancelled) return
        failures = 0
        setSnapshot(next)
        setLastUpdatedAt(next?.updatedAt || new Date().toISOString())
        setConnection(CONNECTION_STATUS.live)
        schedule(statusRef.current === 'live' ? LIVE_POLL_MS : IDLE_POLL_MS)
      } catch (error) {
        if (cancelled || controller?.signal?.aborted) return
        failures += 1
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
      clearTimer()
      schedule(RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1])
    }

    const handleOnline = () => {
      failures = 0
      setConnection(CONNECTION_STATUS.reconnecting)
      requestNow()
    }

    retryRef.current = () => {
      failures = 0
      setConnection((current) => (current === CONNECTION_STATUS.live ? current : CONNECTION_STATUS.reconnecting))
      requestNow()
    }

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    schedule(0)

    return () => {
      cancelled = true
      clearTimer()
      if (controller) controller.abort()
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      retryRef.current = () => {}
    }
  }, [matchId])

  const retry = useCallback(() => {
    retryRef.current()
  }, [])

  const updateSnapshot = useCallback((updater) => {
    setSnapshot((previous) => {
      if (typeof updater === 'function') return updater(previous)
      return { ...previous, ...updater }
    })
  }, [])

  return { snapshot, connection, lastUpdatedAt, retry, updateSnapshot }
}
