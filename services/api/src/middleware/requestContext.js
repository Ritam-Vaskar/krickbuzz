import { randomUUID } from 'node:crypto'
import { REQUEST_ID_HEADER } from '../config/constants.js'
import { logger } from '../lib/logger.js'

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{8,64}$/

export function requestContext(req, res, next) {
  const incoming = req.get(REQUEST_ID_HEADER)
  const requestId = typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID()

  req.id = requestId
  req.log = logger.child({ requestId })
  res.setHeader('X-Request-Id', requestId)

  const startedAt = process.hrtime.bigint()

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6
    // req.originalUrl is stable through routing; drop the query string so tokens never reach logs.
    const pathname = String(req.originalUrl ?? req.url ?? '').split('?')[0]
    const fields = {
      method: req.method,
      path: pathname,
      statusCode: res.statusCode,
      durationMs: Math.round(durationMs * 100) / 100,
    }

    if (res.statusCode >= 500) req.log.error('request completed', fields)
    else if (res.statusCode >= 400) req.log.warn('request completed', fields)
    else req.log.info('request completed', fields)
  })

  next()
}
