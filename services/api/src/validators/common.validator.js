import { z } from 'zod'

export const idSchema = z
  .string()
  .trim()
  .min(1, 'Identifier is required.')
  .max(64, 'Identifier is too long.')
  .regex(/^[A-Za-z0-9_-]+$/, 'Identifier contains unsupported characters.')

export const idParamSchema = z.object({ id: idSchema }).strict()

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .strict()
