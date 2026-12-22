import { ApiError } from '../utils/ApiError.js'

export function notFound(req, res, next) {
  next(new ApiError('The requested resource was not found.', { status: 404, code: 'NOT_FOUND' }))
}
