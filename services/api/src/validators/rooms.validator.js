import { z } from 'zod'

export const roomIdParamsSchema = z.object({
  roomId: z.string().trim().min(1, 'roomId is required.').max(64, 'roomId is too long.'),
})

export const listRoomsQuerySchema = z.object({
  matchId: z.string().trim().min(1, 'matchId is required.').max(200, 'matchId is too long.'),
})

export const createRoomSchema = z
  .object({
    matchId: z.string().trim().min(1, 'matchId is required.').max(200, 'matchId is too long.'),
    name: z
      .string({ message: 'Room name must be a string.' })
      .trim()
      .min(2, 'Room name must be at least 2 characters.')
      .max(80, 'Room name must be at most 80 characters.'),
  })
  .strict()

export const joinRoomSchema = z
  .object({
    code: z
      .string({ message: 'Room code must be a string.' })
      .trim()
      .min(4, 'Room code is required.')
      .max(16, 'Room code is too long.')
      .transform((value) => value.toUpperCase()),
  })
  .strict()

export const roomMessagesQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export const postRoomMessageSchema = z
  .object({
    ciphertext: z
      .string({ message: 'ciphertext must be a base64url string.' })
      .trim()
      .min(1, 'ciphertext is required.')
      .max(4096, 'ciphertext is too long.')
      .regex(/^[A-Za-z0-9_-]+$/, 'ciphertext must be valid base64url.'),
    iv: z
      .string({ message: 'iv must be a base64url string.' })
      .trim()
      .min(8, 'iv is required.')
      .max(64, 'iv is too long.')
      .regex(/^[A-Za-z0-9_-]+$/, 'iv must be valid base64url.'),
    version: z.number().int().min(1).max(10).default(1),
  })
  .strict()
