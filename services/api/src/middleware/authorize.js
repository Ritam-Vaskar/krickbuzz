import { ROLES } from '../config/constants.js'
import { ApiError } from '../utils/ApiError.js'

// Usage: router.get('/admin', authenticate, authorizeRole(ROLES.ADMIN), handler)
// Roles are read from req.auth, which `authenticate` resolves from the database.
export function authorizeRole(...allowedRoles) {
  const roles = allowedRoles.flat().filter((role) => typeof role === 'string' && role.length > 0)
  if (roles.length === 0) {
    throw new TypeError('authorizeRole() requires at least one role.')
  }

  return function authorizeRoleMiddleware(req, res, next) {
    const role = req.auth?.role
    if (!role) {
      next(new ApiError('Authentication is required.', { status: 401, code: 'UNAUTHENTICATED' }))
      return
    }
    if (!roles.includes(role)) {
      next(new ApiError('You do not have permission to perform this action.', { status: 403, code: 'FORBIDDEN' }))
      return
    }
    next()
  }
}

export const authorize = authorizeRole

export const requireAdmin = authorizeRole(ROLES.ADMIN)
