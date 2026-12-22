import { z } from 'zod'

export const MAX_CHAT_MESSAGE_LENGTH = 240
export const MAX_CHAT_HISTORY_LIMIT = 100

export const chatMessageSchema = z
  .object({
    text: z
      .string({ message: 'text must be a string.' })
      .trim()
      .min(1, 'Message cannot be empty.')
      .max(MAX_CHAT_MESSAGE_LENGTH, `Messages are limited to ${MAX_CHAT_MESSAGE_LENGTH} characters.`),
  })
  .strict()

export const chatHistoryQuerySchema = z.object({
  limit: z
    .string({ message: 'limit must be a single integer value.' })
    .regex(/^\d+$/, 'limit must be a positive integer.')
    .transform((value) => Number(value))
    .refine(
      (value) => Number.isSafeInteger(value) && value >= 1 && value <= MAX_CHAT_HISTORY_LIMIT,
      `limit must be between 1 and ${MAX_CHAT_HISTORY_LIMIT}.`,
    )
    .optional(),
})
