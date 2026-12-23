import { Router } from 'express'
import { z } from 'zod'
import { authenticate } from '../middleware/authenticate.js'
import { requireAdmin } from '../middleware/authorize.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import {
  controlSimulator,
  getOverview,
  listUsers,
  pollExternalLiveMatches,
  syncExternalFixtures,
} from '../controllers/admin.controller.js'

const simulatorActionSchema = z
  .object({
    action: z.enum(['start', 'pause', 'resume', 'reset']),
  })
  .strict()

export const adminRouter = Router()

adminRouter.use(authenticate, requireAdmin)

adminRouter.get('/overview', asyncHandler(getOverview))
adminRouter.get('/users', asyncHandler(listUsers))
adminRouter.post(
  '/simulator/controls',
  validate({ body: simulatorActionSchema }),
  asyncHandler(controlSimulator),
)
adminRouter.post('/provider/sync', asyncHandler(syncExternalFixtures))
adminRouter.post('/provider/poll', asyncHandler(pollExternalLiveMatches))
