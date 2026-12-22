import { getWebSocketUrl } from '@/lib/config'
import { createWebSocketTicket } from './auth'

const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 15000]

export function connectMatchSocket({ matchId, getSince, onFrame, onStatus }) {
  let stopped = false
  let socket = null
  let retryTimer = null
  let retryIndex = 0
  let online = typeof navigator === 'undefined' || navigator.onLine

  const setStatus = (status) => {
    if (!stopped) onStatus?.(status)
  }

  function scheduleReconnect() {
    if (stopped || !online || retryTimer) return
    const delay = RETRY_DELAYS_MS[Math.min(retryIndex, RETRY_DELAYS_MS.length - 1)]
    retryIndex += 1
    setStatus(online ? 'reconnecting' : 'offline')
    retryTimer = window.setTimeout(() => {
      retryTimer = null
      void connect()
    }, delay)
  }

  async function connect() {
    if (stopped || !online) {
      setStatus('offline')
      return
    }

    setStatus('reconnecting')
    try {
      const base = getWebSocketUrl()
      if (!base) throw new Error('WebSocket URL is not configured.')

      const ticketResponse = await createWebSocketTicket()
      const ticket = ticketResponse?.ticket ?? ticketResponse?.data?.ticket
      if (typeof ticket !== 'string' || ticket.length === 0) {
        throw new Error('The server did not issue a WebSocket ticket.')
      }

      const url = new URL(base)
      url.searchParams.set('matchId', matchId)
      url.searchParams.set('since', String(Math.max(0, Number(getSince()) || 0)))
      url.searchParams.set('ticket', ticket)

      const nextSocket = new WebSocket(url)
      socket = nextSocket

      nextSocket.addEventListener('open', () => {
        if (socket !== nextSocket || stopped) return
        retryIndex = 0
        setStatus('live')
      })

      nextSocket.addEventListener('message', (event) => {
        if (socket !== nextSocket || stopped || typeof event.data !== 'string') return
        let frame
        try {
          frame = JSON.parse(event.data)
        } catch {
          return
        }
        onFrame?.(frame)
      })

      nextSocket.addEventListener('close', () => {
        if (socket === nextSocket) socket = null
        scheduleReconnect()
      })

      nextSocket.addEventListener('error', () => {
        setStatus('reconnecting')
      })
    } catch (error) {
      if (!stopped) {
        onStatus?.(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting')
        scheduleReconnect()
      }
    }
  }

  const onOnline = () => {
    online = true
    retryIndex = 0
    if (!socket && !retryTimer) void connect()
  }
  const onOffline = () => {
    online = false
    if (retryTimer) window.clearTimeout(retryTimer)
    retryTimer = null
    if (socket) socket.close()
    setStatus('offline')
  }

  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
  void connect()

  return function disconnect() {
    stopped = true
    window.removeEventListener('online', onOnline)
    window.removeEventListener('offline', onOffline)
    if (retryTimer) window.clearTimeout(retryTimer)
    retryTimer = null
    if (socket) {
      socket.close(1000, 'Client disconnected')
      socket = null
    }
  }
}
