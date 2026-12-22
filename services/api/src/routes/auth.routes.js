import { Router } from 'express'
import { authenticate } from '../middleware/authenticate.js'
import { createAuthRateLimiter } from '../middleware/rateLimit.js'
import { validate } from '../middleware/validate.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { changePasswordSchema, loginSchema, registerSchema } from '../validators/auth.validator.js'
import { idParamSchema } from '../validators/common.validator.js'
import {
  changePassword,
  createWebSocketTicket,
  listSessions,
  login,
  logout,
  logoutAll,
  me,
  refresh,
  revokeSession,
  signup,
} from '../controllers/auth.controller.js'

export const authRouter = Router()

const signupLimiter = createAuthRateLimiter({ prefix: 'rl:auth:signup:' })
const loginLimiter = createAuthRateLimiter({ prefix: 'rl:auth:login:' })
const refreshLimiter = createAuthRateLimiter({ prefix: 'rl:auth:refresh:' })

// Token-bearing responses must never be cached by browsers or intermediaries.
authRouter.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Pragma', 'no-cache')
  next()
})

authRouter.post(
  '/signup',
  signupLimiter,
  validate({ body: registerSchema }),
  asyncHandler(signup),
)
authRouter.post(
  '/login',
  loginLimiter,
  validate({ body: loginSchema }),
  asyncHandler(login),
)
authRouter.post('/refresh', refreshLimiter, asyncHandler(refresh))
authRouter.post('/logout', asyncHandler(logout))
authRouter.post('/logout-all', authenticate, asyncHandler(logoutAll))
authRouter.get('/me', authenticate, asyncHandler(me))
authRouter.get('/sessions', authenticate, asyncHandler(listSessions))
authRouter.delete(
  '/sessions/:id',
  authenticate,
  validate({ params: idParamSchema }),
  asyncHandler(revokeSession),
)
authRouter.post(
  '/change-password',
  authenticate,
  validate({ body: changePasswordSchema }),
  asyncHandler(changePassword),
)
authRouter.post('/ws-ticket', authenticate, asyncHandler(createWebSocketTicket))
