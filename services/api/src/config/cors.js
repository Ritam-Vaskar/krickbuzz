import { env } from './env.js'
import { REQUEST_ID_HEADER } from './constants.js'
import { ApiError } from '../utils/ApiError.js'

export const allowedOrigins = env.corsOrigins

export function isOriginAllowed(origin) {
  return typeof origin === 'string' && allowedOrigins.includes(origin)
}

export function buildCorsOptions() {
  return {
    origin(origin, callback) {
      if (!origin) {
        callback(null, true)
        return
      }
      if (isOriginAllowed(origin)) {
        callback(null, origin)
        return
      }
      callback(new ApiError('Request origin is not allowed.', { status: 403, code: 'ORIGIN_NOT_ALLOWED' }))
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', env.cookies.csrfHeaderName, REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER, 'RateLimit', 'RateLimit-Policy', 'Retry-After'],
    maxAge: 600,
    optionsSuccessStatus: 204,
  }
}
