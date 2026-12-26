import './setup-env.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createFriendRoomService, FRIEND_ROOM_FRAME_TYPE } from '../src/services/friend-room.service.js'
import { postRoomMessageSchema } from '../src/validators/rooms.validator.js'

test('friendRoomService creates rooms, joins by code, enforces membership, and broadcasts ciphertext only', async () => {
  const rooms = []
  const members = []
  const messages = []
  const published = []

  const db = {
    match: {
      findUnique: async ({ where }) => (where.id === 'demo' ? { id: 'demo', status: 'LIVE' } : null),
    },
    $transaction: async (cb) => cb(db),
    friendRoom: {
      create: async ({ data }) => {
        const room = { id: `room_${rooms.length + 1}`, ...data, createdAt: new Date('2026-12-26T00:00:00Z') }
        rooms.push(room)
        return room
      },
      findUnique: async ({ where, include }) => {
        const room = rooms.find((r) => (where.id ? r.id === where.id : r.code === where.code))
        if (!room) return null
        const roomMembers = members.filter((m) => m.roomId === room.id)
        const result = { ...room }
        if (include?._count) result._count = { members: roomMembers.length }
        if (include?.members?.where?.userId) {
          result.members = roomMembers.filter((m) => m.userId === include.members.where.userId)
        }
        return result
      },
      findMany: async ({ where }) =>
        rooms
          .filter((r) => r.matchId === where.matchId && members.some((m) => m.roomId === r.id && m.userId === where.members.some.userId))
          .map((r) => ({ ...r, _count: { members: members.filter((m) => m.roomId === r.id).length } })),
    },
    friendRoomMember: {
      create: async ({ data }) => {
        const member = { id: `mem_${members.length + 1}`, ...data }
        members.push(member)
        return member
      },
      upsert: async ({ where, create }) => {
        const existing = members.find(
          (m) => m.roomId === where.roomId_userId.roomId && m.userId === where.roomId_userId.userId,
        )
        if (existing) return existing
        const member = { id: `mem_${members.length + 1}`, ...create }
        members.push(member)
        return member
      },
    },
    friendMessage: {
      create: async ({ data }) => {
        const msg = {
          id: `fmsg_${messages.length + 1}`,
          ...data,
          createdAt: new Date('2026-12-26T00:01:00Z'),
          user: { id: data.userId, name: data.userId === 'user_1' ? 'Aarav' : 'Rohan' },
        }
        messages.push(msg)
        return msg
      },
      findMany: async ({ where }) => messages.filter((m) => m.roomId === where.roomId),
    },
  }

  const service = createFriendRoomService({
    db,
    redis: {
      publish: async (channel, raw) => {
        published.push({ channel, envelope: JSON.parse(raw) })
        return 1
      },
    },
    rateLimiter: { consume: async () => ({ allowed: true }) },
    log: { info() {}, warn() {}, error() {} },
  })

  const { room } = await service.createRoom({ userId: 'user_1', matchId: 'demo', name: 'Watch Party' })
  assert.match(room.code, /^KB-[A-Z0-9]{6}$/)
  assert.equal(room.memberCount, 1)

  // Non-member cannot read or post
  await assert.rejects(
    () => service.listRoomMessages({ userId: 'user_2', roomId: room.id }),
    (err) => err.status === 403 && err.code === 'ROOM_ACCESS_DENIED',
  )

  // Join by code
  const joined = await service.joinRoom({ userId: 'user_2', code: room.code.toLowerCase() })
  assert.equal(joined.room.id, room.id)
  assert.equal(joined.room.memberCount, 2)

  // Post encrypted ciphertext (no plaintext ever reaches the backend)
  const { message } = await service.postRoomMessage({
    userId: 'user_2',
    roomId: room.id,
    ciphertext: 'abcDEF123_-',
    iv: 'iv1234567890',
    version: 1,
  })

  assert.equal(message.ciphertext, 'abcDEF123_-')
  assert.equal(message.iv, 'iv1234567890')
  assert.equal(published.length, 1)
  assert.equal(published[0].envelope.room, 'match:demo')
  assert.equal(published[0].envelope.frame.type, FRIEND_ROOM_FRAME_TYPE)
  assert.equal(published[0].envelope.frame.data.ciphertext, 'abcDEF123_-')

  const history = await service.listRoomMessages({ userId: 'user_1', roomId: room.id })
  assert.equal(history.messages.length, 1)
  assert.equal(history.messages[0].mine, false)
})

test('postRoomMessageSchema rejects non-base64url ciphertext or iv', () => {
  assert.equal(
    postRoomMessageSchema.safeParse({ ciphertext: 'plain text!', iv: 'iv12345678' }).success,
    false,
  )
  assert.equal(
    postRoomMessageSchema.safeParse({ ciphertext: 'YWJjZA', iv: 'iv1234567890' }).success,
    true,
  )
})
