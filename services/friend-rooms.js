import { apiRequest } from './http'

export async function listFriendRooms(matchId) {
  const payload = await apiRequest(`/rooms?matchId=${encodeURIComponent(matchId)}`)
  return payload?.rooms ?? []
}

export async function createFriendRoom({ matchId, name }) {
  const payload = await apiRequest('/rooms', {
    method: 'POST',
    body: { matchId, name },
  })
  return payload?.room
}

export async function joinFriendRoom({ code }) {
  const payload = await apiRequest('/rooms/join', {
    method: 'POST',
    body: { code },
  })
  return payload?.room
}

export async function listFriendRoomMessages(roomId, { limit = 50 } = {}) {
  const payload = await apiRequest(
    `/rooms/${encodeURIComponent(roomId)}/messages?limit=${encodeURIComponent(limit)}`,
  )
  return {
    room: payload?.room ?? null,
    messages: payload?.messages ?? [],
  }
}

export async function postFriendRoomMessage(roomId, { ciphertext, iv, version = 1 }) {
  const payload = await apiRequest(`/rooms/${encodeURIComponent(roomId)}/messages`, {
    method: 'POST',
    body: { ciphertext, iv, version },
  })
  return payload?.message
}
