import { COOKIE_NAMES, clearedCookieOptions, refreshCookieOptions } from '../config/cookies.js'
import { env } from '../config/env.js'
import { authService } from '../services/auth.service.js'
import { wsTicketService } from '../services/wsTicket.service.js'
import { ApiError } from '../utils/ApiError.js'

function requestMeta(req) {
  return {
    ipAddress: typeof req.ip === 'string' ? req.ip : null,
    userAgent: typeof req.get('user-agent') === 'string' ? req.get('user-agent') : null,
  }
}

function setRefreshCookie(res, refreshToken) {
  res.cookie(COOKIE_NAMES.refresh, refreshToken, refreshCookieOptions())
}

function clearRefreshCookie(res) {
  res.clearCookie(COOKIE_NAMES.refresh, {
    ...clearedCookieOptions(env.cookies.refreshPath),
    httpOnly: true,
  })
}

function readRefreshCookie(req) {
  const value = req.cookies?.[COOKIE_NAMES.refresh]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function sendTokenResponse(res, status, { token, refreshToken, user, accessTokenExpiresIn }) {
  setRefreshCookie(res, refreshToken)
  res.status(status).json({ token, user, accessTokenExpiresIn })
}

export async function signup(req, res) {
  const { name, email, password } = req.validated.body
  const result = await authService.signup({ name, email, password, meta: requestMeta(req) })
  sendTokenResponse(res, 201, result)
}

export async function login(req, res) {
  const { email, password } = req.validated.body
  const result = await authService.login({ email, password, meta: requestMeta(req) })
  sendTokenResponse(res, 200, result)
}

export async function refresh(req, res, next) {
  const refreshToken = readRefreshCookie(req)

  try {
    const result = await authService.refresh({ refreshToken, meta: requestMeta(req) })

    if (result.status === 'rotated') {
      sendTokenResponse(res, 200, result)
      return
    }

    clearRefreshCookie(res)

    if (result.status === 'reuse') {
      next(new ApiError('Refresh token is no longer valid.', { status: 401, code: 'REFRESH_TOKEN_REUSED' }))
      return
    }
    if (result.status === 'expired') {
      next(new ApiError('Session has expired. Please sign in again.', { status: 401, code: 'REFRESH_TOKEN_EXPIRED' }))
      return
    }
    if (result.status === 'inactive') {
      next(new ApiError('Session expired due to inactivity. Please sign in again.', { status: 401, code: 'SESSION_INACTIVE' }))
      return
    }
    if (result.status === 'account_inactive') {
      next(new ApiError('Account is not active.', { status: 403, code: 'ACCOUNT_INACTIVE' }))
      return
    }
    next(new ApiError('Refresh token is missing or invalid.', { status: 401, code: 'REFRESH_TOKEN_INVALID' }))
  } catch (error) {
    clearRefreshCookie(res)
    next(error)
  }
}

export async function logout(req, res) {
  const refreshToken = readRefreshCookie(req)
  if (refreshToken) {
    await authService.logout({ refreshToken })
  }
  clearRefreshCookie(res)
  res.status(200).json({ success: true })
}

export async function logoutAll(req, res) {
  const { revokedSessions } = await authService.logoutAll(req.auth.userId)
  clearRefreshCookie(res)
  res.status(200).json({ success: true, revokedSessions })
}

export function me(req, res) {
  res.status(200).json({ user: req.auth.user })
}

export async function listSessions(req, res) {
  const sessions = await authService.listSessions(req.auth.userId, req.auth.sessionId)
  res.status(200).json({ sessions })
}

export async function revokeSession(req, res) {
  await authService.revokeSession(req.auth.userId, req.validated.params.id)
  res.status(200).json({ success: true })
}

export async function changePassword(req, res) {
  const { currentPassword, newPassword } = req.validated.body
  const { revokedSessions } = await authService.changePassword({
    userId: req.auth.userId,
    currentPassword,
    newPassword,
  })
  clearRefreshCookie(res)
  res.status(200).json({ success: true, revokedSessions })
}

export async function createWebSocketTicket(req, res) {
  const ticket = await wsTicketService.issue({
    userId: req.auth.userId,
    role: req.auth.role,
    sessionId: req.auth.sessionId,
  })
  res.status(201).json(ticket)
}
