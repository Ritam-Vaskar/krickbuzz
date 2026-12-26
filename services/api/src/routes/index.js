import { Router } from 'express'
import { healthRouter } from './health.routes.js'
import { securityRouter } from './security.routes.js'
import { authRouter } from './auth.routes.js'
import { adminRouter } from './admin.routes.js'
import { matchesRouter } from './matches.routes.js'
import { notificationsRouter } from './notifications.routes.js'
import { roomsRouter } from './rooms.routes.js'
import { issueCsrfToken, csrfProtection } from '../middleware/csrf.js'
import { apiRateLimiter } from '../middleware/rateLimit.js'

export const apiRouter = Router()

// Liveness/readiness probes stay outside rate limiting and CSRF handling.
apiRouter.use('/health', healthRouter)

// From here on every /api route gets a CSRF cookie, Redis-backed rate limiting
// and CSRF verification for state-changing methods. Feature routers mount below
// this line, so they are protected by default.
apiRouter.use(issueCsrfToken)
apiRouter.use(apiRateLimiter)
apiRouter.use(csrfProtection)

apiRouter.use('/', securityRouter)
apiRouter.use('/auth', authRouter)
apiRouter.use('/admin', adminRouter)
apiRouter.use('/matches', matchesRouter)
apiRouter.use('/notifications', notificationsRouter)
apiRouter.use('/rooms', roomsRouter)
