import { Router } from 'express'
import { ROLES } from '../config/constants.js'
import { listChatMessages, postChatMessage } from '../controllers/chat.controller.js'
import {
  askMatch,
  getBalls,
  getMatch,
  getMatchLeaderboard,
  getMatches,
  getScorecard,
  replayMatchDeliveries,
  scoreMatchBall,
  scoreOverPredictions,
  simulateMatch,
  submitPrediction,
} from '../controllers/matches.controller.js'
import { authenticate, optionalAuthenticate } from '../middleware/authenticate.js'
import { authorizeRole, requireAdmin } from '../middleware/authorize.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { chatHistoryQuerySchema, chatMessageSchema } from '../validators/chat.validator.js'
import {
  askMatchSchema,
  createPredictionSchema,
  listMatchesQuerySchema,
  matchBallsQuerySchema,
  matchIdParamsSchema,
  replayDeliveriesSchema,
  scoreBallSchema,
  scoreOverSchema,
  simulateActionSchema,
} from '../validators/matches.validator.js'

export const matchesRouter = Router()

matchesRouter.get('/', validate({ query: listMatchesQuerySchema }), asyncHandler(getMatches))

matchesRouter.post(
  '/:id/simulate',
  authenticate,
  requireAdmin,
  validate({ params: matchIdParamsSchema, body: simulateActionSchema }),
  asyncHandler(simulateMatch),
)

matchesRouter.post(
  '/:id/predictions',
  authenticate,
  authorizeRole(ROLES.FAN, ROLES.ADMIN),
  validate({ params: matchIdParamsSchema, body: createPredictionSchema }),
  asyncHandler(submitPrediction),
)

matchesRouter.get(
  '/:id/leaderboard',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getMatchLeaderboard),
)

matchesRouter.post(
  '/:id/score-over',
  authenticate,
  requireAdmin,
  validate({ params: matchIdParamsSchema, body: scoreOverSchema }),
  asyncHandler(scoreOverPredictions),
)

matchesRouter.post(
  '/:id/balls',
  authenticate,
  requireAdmin,
  validate({ params: matchIdParamsSchema, body: scoreBallSchema }),
  asyncHandler(scoreMatchBall),
)

matchesRouter.post(
  '/:id/replay',
  authenticate,
  requireAdmin,
  validate({ params: matchIdParamsSchema, body: replayDeliveriesSchema }),
  asyncHandler(replayMatchDeliveries),
)

matchesRouter.get(
  '/:id/balls',
  validate({ params: matchIdParamsSchema, query: matchBallsQuerySchema }),
  asyncHandler(getBalls),
)

matchesRouter.get(
  '/:id/scorecard',
  validate({ params: matchIdParamsSchema }),
  asyncHandler(getScorecard),
)

matchesRouter.get(
  '/:id/chat',
  optionalAuthenticate,
  validate({ params: matchIdParamsSchema, query: chatHistoryQuerySchema }),
  asyncHandler(listChatMessages),
)

matchesRouter.post(
  '/:id/chat',
  authenticate,
  validate({ params: matchIdParamsSchema, body: chatMessageSchema }),
  asyncHandler(postChatMessage),
)

matchesRouter.post(
  '/:id/ask',
  validate({ params: matchIdParamsSchema, body: askMatchSchema }),
  asyncHandler(askMatch),
)

matchesRouter.get('/:id', validate({ params: matchIdParamsSchema }), asyncHandler(getMatch))
