import { z } from 'zod'

const MAX_BALL_PAGE_SIZE = 1000

const STATUS_ALIASES = {
  live: 'LIVE',
  upcoming: 'SCHEDULED',
  scheduled: 'SCHEDULED',
  completed: 'COMPLETED',
  historical: 'HISTORICAL',
  replay: 'REPLAY',
}

function parseIntegerQuery(field, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  return z
    .string({ message: `${field} must be a single integer value.` })
    .regex(/^\d+$/, `${field} must be a non-negative integer.`)
    .transform((value) => Number(value))
    .refine((value) => Number.isSafeInteger(value) && value >= min && value <= max, {
      message: `${field} is out of range.`,
    })
}

export const matchIdParamsSchema = z.object({
  id: z.string().trim().min(1, 'Match id is required.').max(200, 'Match id is too long.'),
})

export const listMatchesQuerySchema = z.object({
  status: z
    .string()
    .trim()
    .toLowerCase()
    .transform((value) => STATUS_ALIASES[value])
    .refine((value) => typeof value === 'string', {
      message: 'status must be one of live, upcoming, completed, historical or replay.',
    })
    .optional(),
})

export const matchBallsQuerySchema = z.object({
  since: parseIntegerQuery('since').optional(),
  limit: parseIntegerQuery('limit', { min: 1, max: MAX_BALL_PAGE_SIZE }).optional(),
})

export const simulateActionSchema = z
  .object({
    action: z.enum(['start', 'stop', 'reset'], {
      message: 'action must be start, stop or reset.',
    }),
  })
  .strict()

export const PREDICTION_BUCKETS = ['0-5', '6-10', '11+']

export const createPredictionSchema = z
  .object({
    innings: z
      .number({ message: 'innings must be a positive integer.' })
      .int('innings must be a positive integer.')
      .min(1, 'innings must be a positive integer.')
      .max(10, 'innings is out of range.'),
    over: z
      .number({ message: 'over must be a non-negative integer.' })
      .int('over must be a non-negative integer.')
      .min(0, 'over must be a non-negative integer.')
      .max(199, 'over is out of range.'),
    bucket: z.enum(PREDICTION_BUCKETS, {
      message: 'bucket must be one of 0-5, 6-10 or 11+.',
    }),
  })
  .strict()

export const scoreOverSchema = z
  .object({
    innings: z
      .number({ message: 'innings must be a positive integer.' })
      .int('innings must be a positive integer.')
      .min(1, 'innings must be a positive integer.')
      .max(10, 'innings is out of range.'),
    over: z
      .number({ message: 'over must be a non-negative integer.' })
      .int('over must be a non-negative integer.')
      .min(0, 'over must be a non-negative integer.')
      .max(199, 'over is out of range.'),
  })
  .strict()

export const askMatchSchema = z
  .object({
    question: z
      .string({ message: 'question must be a string.' })
      .trim()
      .min(3, 'question must contain at least 3 characters.')
      .max(500, 'question is too long.')
  })
  .strict()

export { MAX_BALL_PAGE_SIZE }
