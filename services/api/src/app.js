import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import { env } from './config/env.js'
import { buildCorsOptions } from './config/cors.js'
import { requestContext } from './middleware/requestContext.js'
import { apiRouter } from './routes/index.js'
import { notFound } from './middleware/notFound.js'
import { errorHandler } from './middleware/errorHandler.js'
import { chatService as defaultChatService, createChatService } from './services/chat.service.js'

function buildHelmetOptions() {
  return {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    // This is a JSON API consumed cross-origin by allowlisted frontends; CORS
    // (not CORP) is the access control that matters here.
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    strictTransportSecurity: env.isProduction ? { maxAge: 63072000, includeSubDomains: true } : false,
  }
}

export function createApp({ chatService, moderationService } = {}) {
  const app = express()

  app.locals.chatService =
    chatService ??
    (moderationService ? createChatService({ moderation: moderationService }) : defaultChatService)

  app.disable('x-powered-by')
  if (env.trustProxyHops > 0) app.set('trust proxy', env.trustProxyHops)

  app.use(requestContext)
  app.use(helmet(buildHelmetOptions()))
  app.use((req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    next()
  })
  app.use(cors(buildCorsOptions()))
  app.use(cookieParser())
  app.use(express.json({ limit: '64kb' }))

  app.use('/api', apiRouter)

  app.use(notFound)
  app.use(errorHandler)

  return app
}
