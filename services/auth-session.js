import { getApiBaseUrl } from '@/lib/config'
import { ApiError } from './api-error'

// Access tokens live only in this module's memory — never in localStorage,
// sessionStorage, cookies or the URL. The refresh token stays in the API's
// HttpOnly cookie, and refresh calls are collapsed into one shared promise.

let accessToken = null
let csrfToken = null
let csrfHeaderName = 'x-csrf-token'
let csrfPromise = null
let refreshPromise = null
const listeners = new Set()

function emit(event) {
  for (const listener of listeners) {
    try {
      listener(event)
    } catch {
      // Listener failures must not break auth flow.
    }
  }
}

export function subscribeAuthSession(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getAccessToken() {
  return accessToken
}

export function setAuthenticatedSession({ token, user }) {
  accessToken = token
  emit({ type: 'authenticated', user })
}

export function clearAuthState(reason = null) {
  accessToken = null
  emit({ type: 'unauthenticated', reason })
}

function requireApiBaseUrl() {
  const baseUrl = getApiBaseUrl()
  if (!baseUrl) {
    throw new ApiError(
      'The account service is not configured. Add NEXT_PUBLIC_API_URL to connect your Express API.',
      { code: 'API_NOT_CONFIGURED' },
    )
  }
  return baseUrl
}

export function resetCsrfToken() {
  csrfToken = null
}

export async function ensureCsrfToken({ force = false } = {}) {
  if (!force && csrfToken) {
    return { token: csrfToken, headerName: csrfHeaderName }
  }
  if (!force && csrfPromise) return csrfPromise

  csrfPromise = (async () => {
    const baseUrl = requireApiBaseUrl()
    let response
    try {
      response = await fetch(`${baseUrl}/csrf-token`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      })
    } catch (error) {
      throw new ApiError('Unable to reach the account service. Check your connection and try again.', {
        code: 'NETWORK_ERROR',
        cause: error,
      })
    }

    const payload = await response.json().catch(() => null)
    const data = payload?.data ?? payload
    if (!response.ok || typeof data?.csrfToken !== 'string') {
      throw new ApiError('Unable to start a secure session with the account service.', {
        status: response.status,
        code: 'CSRF_BOOTSTRAP_FAILED',
        details: payload,
      })
    }

    csrfToken = data.csrfToken
    csrfHeaderName = typeof data.headerName === 'string' && data.headerName ? data.headerName : 'x-csrf-token'
    return { token: csrfToken, headerName: csrfHeaderName }
  })().finally(() => {
    csrfPromise = null
  })

  return csrfPromise
}

export function refreshAccessToken() {
  if (refreshPromise) return refreshPromise

  refreshPromise = (async () => {
    const hadSession = Boolean(accessToken)
    try {
      const baseUrl = requireApiBaseUrl()
      const csrf = await ensureCsrfToken()
      const response = await fetch(`${baseUrl}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          [csrf.headerName]: csrf.token,
        },
      })

      const payload = await response.json().catch(() => null)
      if (!response.ok) {
        throw new ApiError(payload?.message || 'Your session has expired. Please sign in again.', {
          status: response.status,
          code: typeof payload?.code === 'string' ? payload.code : 'REFRESH_FAILED',
          details: payload,
        })
      }

      const token = payload?.token
      const user = payload?.user
      if (typeof token !== 'string' || !user) {
        throw new ApiError('Unexpected response while refreshing your session.', {
          code: 'INVALID_RESPONSE',
        })
      }

      accessToken = token
      emit({ type: 'authenticated', user })
      return { token, user }
    } catch (error) {
      clearAuthState(hadSession ? 'expired' : null)
      if (error instanceof ApiError) throw error
      throw new ApiError('Unable to reach the account service. Check your connection and try again.', {
        code: 'NETWORK_ERROR',
        cause: error,
      })
    }
  })().finally(() => {
    refreshPromise = null
  })

  return refreshPromise
}
