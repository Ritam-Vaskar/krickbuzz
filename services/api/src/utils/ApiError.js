export class ApiError extends Error {
  constructor(message, { status = 500, code = 'INTERNAL_ERROR', details, expose, cause, headers } = {}) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.expose = expose ?? status < 500
    if (headers && typeof headers === 'object') this.headers = headers
    Error.captureStackTrace?.(this, ApiError)
  }

  toJSON(requestId) {
    return {
      message: this.expose ? this.message : 'Something went wrong on our side. Please try again.',
      code: this.code,
      ...(this.details !== undefined ? { details: this.details } : {}),
      ...(requestId ? { requestId } : {}),
    }
  }
}
