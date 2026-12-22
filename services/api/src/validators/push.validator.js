import { z } from 'zod'

const base64Url = z.string().regex(/^[A-Za-z0-9_-]+={0,2}$/)

export const pushSubscriptionSchema = z
  .object({
    endpoint: z.string().url().max(2048),
    expirationTime: z.number().int().positive().max(8640000000000000).nullable().optional(),
    keys: z
      .object({
        p256dh: base64Url,
        auth: base64Url,
      })
      .strict(),
  })
  .strict()

export const pushPreferencesSchema = z
  .object({
    wickets: z.boolean(),
    matchEvents: z.boolean(),
  })
  .strict()

export const removePushSubscriptionSchema = z
  .object({ endpoint: z.string().url().max(2048) })
  .strict()
