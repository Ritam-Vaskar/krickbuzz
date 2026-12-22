import { ApiError } from '../utils/ApiError.js'

const SOURCES = ['params', 'query', 'body']

function readSource(req, source) {
  if (source === 'body') return req.body === undefined ? {} : req.body
  if (source === 'query') return req.query ?? {}
  return req.params ?? {}
}

// Usage: router.post('/', validate({ body: registerSchema }), handler)
// Handlers read parsed, stripped values from req.validated.body/query/params.
// (Express 5 exposes req.query as a getter, so parsed data is stored separately.)
export function validate(schemas) {
  return function validateRequest(req, res, next) {
    const validated = {}

    for (const source of SOURCES) {
      const schema = schemas[source]
      if (!schema) continue

      const result = schema.safeParse(readSource(req, source))
      if (!result.success) {
        const details = result.error.issues.map((issue) => ({
          path: [source, ...issue.path].join('.'),
          message: issue.message,
        }))
        next(new ApiError('Request validation failed.', { status: 400, code: 'VALIDATION_ERROR', details }))
        return
      }
      validated[source] = result.data
    }

    req.validated = validated
    next()
  }
}
