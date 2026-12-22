import { Prisma } from '@prisma/client'
import { ZodError } from 'zod'
import { logger } from '../lib/logger.js'
import { ScoringError } from '../services/scoring.service.js'
import { ApiError } from '../utils/ApiError.js'

function normalizeError(error) {
  if (error instanceof ApiError) return error
  if (error instanceof ScoringError || error?.name === 'ScoringError') {
    const status =
      Number.isInteger(error.status) && error.status >= 400 && error.status < 600
        ? error.status
        : 500
    return new ApiError(error.message, {
      status,
      code: error.code ?? 'SCORING_ERROR',
      expose: status < 500,
    })
  }

  if (error instanceof ZodError) {
    return new ApiError('Request validation failed.', {
      status: 400,
      code: 'VALIDATION_ERROR',
      details: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      })),
    })
  }

  if (error?.type === 'entity.parse.failed') {
    return new ApiError('Request body must be valid JSON.', { status: 400, code: 'INVALID_JSON' })
  }
  if (error?.type === 'entity.too.large') {
    return new ApiError('Request body is too large.', { status: 413, code: 'PAYLOAD_TOO_LARGE' })
  }

  if (typeof Prisma.PrismaClientKnownRequestError === 'function' && error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return new ApiError('A record with those details already exists.', { status: 409, code: 'CONFLICT' })
    }
    if (error.code === 'P2025') {
      return new ApiError('The requested resource was not found.', { status: 404, code: 'NOT_FOUND' })
    }
  }

  return null
}

export function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    next(error)
    return
  }

  const log = req.log ?? logger
  const apiError = normalizeError(error)

  if (apiError) {
    if (apiError.status >= 500) {
      log.error('request failed', { code: apiError.code, status: apiError.status, error })
    }
    if (apiError.headers && typeof apiError.headers === 'object') {
      for (const [name, value] of Object.entries(apiError.headers)) {
        if (value !== undefined && value !== null) res.setHeader(name, String(value))
      }
    }
    res.status(apiError.status).json(apiError.toJSON(req.id))
    return
  }

  log.error('unhandled request error', { error })
  res.status(500).json({
    message: 'Something went wrong on our side. Please try again.',
    code: 'INTERNAL_ERROR',
    requestId: req.id,
  })
}
