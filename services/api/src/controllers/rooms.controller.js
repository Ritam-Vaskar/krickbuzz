import { friendRoomService } from '../services/friend-room.service.js'

export async function createRoom(req, res) {
  const { matchId, name } = req.validated.body
  const result = await friendRoomService.createRoom({
    userId: req.auth.userId,
    matchId,
    name,
  })
  res.status(201).json(result)
}

export async function joinRoom(req, res) {
  const { code } = req.validated.body
  const result = await friendRoomService.joinRoom({
    userId: req.auth.userId,
    code,
  })
  res.status(200).json(result)
}

export async function listRooms(req, res) {
  const { matchId } = req.validated.query
  const result = await friendRoomService.listUserRooms({
    userId: req.auth.userId,
    matchId,
  })
  res.status(200).json(result)
}

export async function listRoomMessages(req, res) {
  const { roomId } = req.validated.params
  const { limit } = req.validated.query ?? {}
  const result = await friendRoomService.listRoomMessages({
    userId: req.auth.userId,
    roomId,
    limit,
  })
  res.status(200).json(result)
}

export async function postRoomMessage(req, res) {
  const { roomId } = req.validated.params
  const { ciphertext, iv, version } = req.validated.body
  const result = await friendRoomService.postRoomMessage({
    userId: req.auth.userId,
    roomId,
    ciphertext,
    iv,
    version,
  })
  res.status(201).json(result)
}
