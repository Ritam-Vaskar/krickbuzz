import { logger as defaultLogger } from '../lib/logger.js'

// Security events are structured log lines with a stable `securityEvent` key.
// Callers must never pass raw tokens, cookies, password hashes or authorization
// headers; only identifiers and request metadata belong here.
export function logSecurityEvent(event, fields = {}, log = defaultLogger) {
  log.warn('security event', {
    securityEvent: event,
    ...fields,
  })
}
