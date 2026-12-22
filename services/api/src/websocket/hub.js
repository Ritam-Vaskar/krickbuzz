import { WebSocket } from 'ws'
import { MAX_ROOMS_PER_CONNECTION } from './protocol.js'

// Transport- and fan-out-agnostic room registry. The gateway feeds it sockets,
// each attached connection owns its catch-up/live state machine, and the
// realtime bridge feeds it Redis Pub/Sub broadcasts. Every API instance keeps
// its own hub; Redis Pub/Sub connects instances.
export function createHub({ log, metrics = null } = {}) {
  const rooms = new Map()
  const sockets = new Set()

  function register(socket) {
    sockets.add(socket)
    if (!socket.rooms) socket.rooms = new Set()
  }

  function unregister(socket) {
    leaveAll(socket)
    sockets.delete(socket)
  }

  function join(socket, room) {
    if (!socket.rooms) socket.rooms = new Set()
    if (socket.rooms.has(room)) return true
    if (socket.rooms.size >= MAX_ROOMS_PER_CONNECTION) return false

    socket.rooms.add(room)
    let members = rooms.get(room)
    if (!members) {
      members = new Set()
      rooms.set(room, members)
    }
    members.add(socket)
    return true
  }

  function leave(socket, room) {
    if (!socket.rooms?.delete(room)) return
    const members = rooms.get(room)
    if (!members) return
    members.delete(socket)
    if (members.size === 0) rooms.delete(room)
  }

  function leaveAll(socket) {
    if (!socket.rooms) return
    for (const room of [...socket.rooms]) leave(socket, room)
  }

  // Returns how many sockets accepted the frame (sent, buffered or queued).
  function broadcast(room, frame, meta = {}) {
    const members = rooms.get(room)
    if (!members || members.size === 0) return 0

    let delivered = 0
    let payload = null

    for (const socket of members) {
      const controller = socket.realtime
      if (controller?.deliver) {
        try {
          const outcome = controller.deliver(room, frame, meta)
          if (outcome !== 'ignored' && outcome !== 'dropped' && outcome !== 'closed') delivered += 1
        } catch (error) {
          log?.warn('websocket delivery handler failed', { room, error })
        }
        continue
      }

      if (socket.readyState !== WebSocket.OPEN) continue
      if (payload === null) payload = JSON.stringify(frame)
      try {
        socket.send(payload, (error) => {
          if (error) log?.warn('websocket send failed', { room, message: error.message })
        })
        delivered += 1
      } catch (error) {
        log?.warn('websocket send failed', { room, message: error?.message })
      }
    }

    return delivered
  }

  function stats() {
    let connectionsLive = 0
    let connectionsCatchingUp = 0
    let authenticatedConnections = 0
    let bufferedEvents = 0

    for (const socket of sockets) {
      const state = socket.realtime?.getState?.()
      if (state?.state === 'LIVE') connectionsLive += 1
      else if (state?.state === 'CATCHING_UP') connectionsCatchingUp += 1
      if (socket.auth?.userId) authenticatedConnections += 1
      bufferedEvents += state?.bufferedEvents ?? 0
    }

    return {
      activeConnections: sockets.size,
      rooms: rooms.size,
      connectionsLive,
      connectionsCatchingUp,
      authenticatedConnections,
      bufferedEvents,
    }
  }

  function getRoomCount(room) {
    return rooms.get(room)?.size ?? 0
  }

  function getRoomMembers(room) {
    return rooms.get(room) ?? null
  }

  function close() {
    for (const socket of [...sockets]) {
      try {
        socket.realtime?.shutdown?.('hub_closed')
      } catch {
        // Best effort during shutdown.
      }
      leaveAll(socket)
      sockets.delete(socket)
    }
    rooms.clear()
    metrics?.inc?.('connectionsClosed', 0)
  }

  return {
    register,
    unregister,
    join,
    leave,
    leaveAll,
    broadcast,
    stats,
    getRoomCount,
    getRoomMembers,
    close,
  }
}
