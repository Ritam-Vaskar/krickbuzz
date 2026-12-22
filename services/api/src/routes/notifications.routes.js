import { Router } from 'express'
import { authenticate } from '../middleware/authenticate.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import {
  pushPreferencesSchema,
  pushSubscriptionSchema,
  removePushSubscriptionSchema,
} from '../validators/push.validator.js'
import { pushService } from '../services/push.service.js'

export const notificationsRouter = Router()

notificationsRouter.get(
  '/push/vapid-public-key',
  asyncHandler(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.json({ publicKey: pushService.getPublicKey() })
  }),
)

notificationsRouter.use(authenticate)
notificationsRouter.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})

notificationsRouter.get(
  '/push/preferences',
  asyncHandler(async (req, res) => {
    res.json(await pushService.getPreferences(req.auth.userId))
  }),
)

notificationsRouter.put(
  '/push/preferences',
  validate({ body: pushPreferencesSchema }),
  asyncHandler(async (req, res) => {
    res.json({
      preferences: await pushService.updatePreferences(req.auth.userId, req.validated.body),
    })
  }),
)

notificationsRouter.post(
  '/push/subscriptions',
  validate({ body: pushSubscriptionSchema }),
  asyncHandler(async (req, res) => {
    res.status(201).json(
      await pushService.saveSubscription(req.auth.userId, req.validated.body),
    )
  }),
)

notificationsRouter.delete(
  '/push/subscriptions',
  validate({ body: removePushSubscriptionSchema }),
  asyncHandler(async (req, res) => {
    res.json(
      await pushService.removeSubscription(req.auth.userId, req.validated.body.endpoint),
    )
  }),
)
