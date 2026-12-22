import { Router } from 'express'
import { getHealth, getReadiness, getRealtimeHealth } from '../controllers/health.controller.js'
import { asyncHandler } from '../utils/asyncHandler.js'

export const healthRouter = Router()

healthRouter.get('/', getHealth)
healthRouter.get('/ready', asyncHandler(getReadiness))
healthRouter.get('/realtime', getRealtimeHealth)
