import { randomBytes, timingSafeEqual } from 'node:crypto'
import { env } from '../config/env.js'
import { COOKIE_NAMES, csrfCookieOptions } from '../config/cookies.js'
import { isOriginAllowed } from '../config/cors.js'
import { ApiError } from '../utils/ApiError.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const TOKEN_PATTERN = /^[a-f0-9]{64}$/
const BEARER_PATTERN = /^Bearer\s+[A-Za-z0-9._~+/-]{8,}=*$/i

function isValidTokenPair(cookieToken, headerToken) {
  if (typeof cookieToken !== 'string' || typeof headerToken !== 'string') return false
  if (!TOKEN_PATTERN.test(cookieToken) || !TOKEN_PATTERN.test(headerToken)) return false

  const cookieBytes = Buffer.from(cookieToken, 'hex')
  const headerBytes = Buffer.from(headerToken, 'hex')
  if (cookieBytes.length !== headerBytes.length) return false
  return timingSafeEqual(cookieBytes, headerBytes)
}

// Double-submit cookie pattern. The CSRF token is intentionally readable by
// frontend JavaScript (HttpOnly=false) so it can be echoed in the CSRF header;
// it is not a credential and grants nothing on its own.
export function issueCsrfToken(req, res, next) {
  const existing = req.cookies?.[COOKIE_NAMES.csrf]
  if (typeof existing === 'string' && TOKEN_PATTERN.test(existing)) {
    res.locals.csrfToken = existing
    next()
    return
  }

  const token = randomBytes(32).toString('hex')
  res.cookie(COOKIE_NAMES.csrf, token, csrfCookieOptions())
  res.locals.csrfToken = token
  next()
}

export function csrfProtection(req, res, next) {
  if (SAFE_METHODS.has(req.method)) {
    next()
    return
  }

  const hasAuthCookie = Boolean(req.cookies?.[COOKIE_NAMES.access] || req.cookies?.[COOKIE_NAMES.refresh])
  const hasBearerToken = BEARER_PATTERN.test(req.get('authorization') ?? '')

  // Bearer tokens are attached explicitly by clients and are never sent
  // automatically cross-site, so cookie-less bearer requests are not CSRF-able.
  if (hasBearerToken && !hasAuthCookie) {
    next()
    return
  }

  const origin = req.get('origin')
  if (origin && !isOriginAllowed(origin)) {
    next(new ApiError('Request origin is not allowed.', { status: 403, code: 'CSRF_ORIGIN_REJECTED' }))
    return
  }

  const cookieToken = req.cookies?.[COOKIE_NAMES.csrf]
  const headerToken = req.get(env.cookies.csrfHeaderName)
  if (!isValidTokenPair(cookieToken, headerToken)) {
    next(new ApiError('A valid CSRF token is required for this request.', { status: 403, code: 'CSRF_TOKEN_INVALID' }))
    return
  }

  next()
}
