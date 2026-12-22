import { ApiError } from './api-error'
import { apiRequest } from './http'
import {
  clearAuthState,
  refreshAccessToken,
  setAuthenticatedSession,
} from './auth-session'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * POST /auth/signup  { name, email, password } -> { token, user }  (201)
 * POST /auth/login   { email, password }       -> { token, user }  (200)
 * POST /auth/refresh                           -> { token, user }  (200)
 * POST /auth/logout                            -> { success: true }
 * POST /auth/logout-all                        -> { success: true, revokedSessions }
 * GET  /auth/me                                -> { user }
 * GET  /auth/sessions                          -> { sessions }
 * DELETE /auth/sessions/:id                    -> { success: true }
 * POST /auth/change-password                   -> { success: true, revokedSessions }
 * POST /auth/ws-ticket                         -> { ticket, expiresInSeconds, expiresAt }
 *
 * Access tokens stay in memory only (services/auth-session.js). The refresh
 * token is an HttpOnly cookie managed by the API.
 */

function readAuthPayload(payload) {
  const data = payload?.data ?? payload
  if (!data || typeof data.token !== 'string' || !data.user) {
    throw new ApiError('Unexpected response while signing in.', { code: 'INVALID_RESPONSE' })
  }
  return data
}

export async function login({ email, password }) {
  const payload = await apiRequest('/auth/login', {
    method: 'POST',
    body: { email, password },
    auth: false,
    retryAuth: false,
  })
  const data = readAuthPayload(payload)
  setAuthenticatedSession({ token: data.token, user: data.user })
  return data.user
}

export async function signup({ name, email, password }) {
  const payload = await apiRequest('/auth/signup', {
    method: 'POST',
    body: { name, email, password },
    auth: false,
    retryAuth: false,
  })
  const data = readAuthPayload(payload)
  setAuthenticatedSession({ token: data.token, user: data.user })
  return data.user
}

export async function restoreSession() {
  let restoredToken = false
  try {
    await refreshAccessToken()
    restoredToken = true
    const user = await fetchCurrentUser()
    if (!user) {
      throw new ApiError('Your session could not be restored. Please sign in again.', {
        code: 'SESSION_RESTORE_FAILED',
      })
    }
    return user
  } catch (error) {
    if (restoredToken) clearAuthState('expired')
    throw error
  }
}

export async function logout() {
  try {
    await apiRequest('/auth/logout', {
      method: 'POST',
      auth: false,
      retryAuth: false,
    })
  } finally {
    clearAuthState()
  }
}

export async function logoutAll() {
  try {
    await apiRequest('/auth/logout-all', { method: 'POST' })
  } finally {
    clearAuthState()
  }
}

export async function fetchCurrentUser() {
  const payload = await apiRequest('/auth/me')
  return payload?.user ?? payload?.data?.user ?? null
}

export async function fetchSessions() {
  const payload = await apiRequest('/auth/sessions')
  const sessions = payload?.sessions ?? payload?.data?.sessions
  return Array.isArray(sessions) ? sessions : []
}

export async function revokeSession(sessionId) {
  await apiRequest(`/auth/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
}

export async function changePassword({ currentPassword, newPassword }) {
  try {
    return await apiRequest('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    })
  } finally {
    // The API revokes every session on password change, including this one.
    clearAuthState()
  }
}

export async function createWebSocketTicket() {
  return apiRequest('/auth/ws-ticket', { method: 'POST' })
}
