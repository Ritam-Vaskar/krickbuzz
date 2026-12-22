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

const wicketDetailsSchema = z
  .object({
    batterName: z.string().trim().min(1).max(80).optional(),
    bowlerName: z.string().trim().min(1).max(80).optional(),
    dismissalType: z.enum([
      'BOWLED',
      'CAUGHT',
      'LBW',
      'RUN_OUT',
      'STUMPED',
      'HIT_WICKET',
      'CAUGHT_AND_BOWLED',
      'RETIRED_HURT',
      'OBSTRUCTING_THE_FIELD',
      'TIMED_OUT',
      'OTHER',
    ]),
    fielderName: z.string().trim().min(1).max(80).nullable().optional(),
    dismissedBatterRuns: z.number().int().min(0).optional(),
    dismissedBatterBalls: z.number().int().min(0).optional(),
    description: z.string().trim().min(1).max(240).nullable().optional(),
  })
  .strict()

export const scoreBallSchema = z
  .object({
    inningsId: z.string().trim().min(1).max(64),
    batterName: z.string().trim().min(1).max(80),
    bowlerName: z.string().trim().min(1).max(80),
    nonStrikerName: z.string().trim().min(1).max(80).nullable().optional(),
    runsOffBat: z.number().int().min(0).max(36).optional(),
    extras: z.number().int().min(0).max(50).optional(),
    extraType: z.enum(['WIDE', 'NO_BALL', 'BYE', 'LEG_BYE', 'PENALTY']).nullable().optional(),
    isWicket: z.boolean().optional(),
    wicket: wicketDetailsSchema.optional(),
    eventId: z.string().trim().min(1).max(128).optional(),
    deliveredAt: z.string().datetime().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const isWicket = data.isWicket === true
    if (isWicket && !data.wicket) {
      ctx.addIssue({
        code: 'custom',
        path: ['wicket'],
        message: 'wicket details are required when isWicket is true.',
      })
    } else if (!isWicket && data.wicket !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['wicket'],
        message: 'wicket details were provided but isWicket is false.',
      })
    }

    const extras = data.extras ?? 0
    const hasExtraType = data.extraType !== undefined && data.extraType !== null
    if ((extras > 0) !== hasExtraType) {
      ctx.addIssue({
        code: 'custom',
        path: ['extraType'],
        message: 'extras and extraType must be provided together.',
      })
    }

    if (data.extraType === 'WIDE' && (data.runsOffBat ?? 0) > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['runsOffBat'],
        message: 'Runs scored off a wide are extras, not runs off bat.',
      })
    }
  })

export const replayDeliveriesSchema = z
  .object({
    deliveries: z
      .array(scoreBallSchema)
      .min(1, 'deliveries must contain at least one delivery.')
      .max(500, 'deliveries cannot exceed 500 items per request.'),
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
