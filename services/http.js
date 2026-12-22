import { getApiBaseUrl } from '@/lib/config'
import { ApiError } from './api-error'
import {
  ensureCsrfToken,
  getAccessToken,
  refreshAccessToken,
  resetCsrfToken,
} from './auth-session'

const DEFAULT_TIMEOUT_MS = 10000
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const AUTH_RETRY_EXEMPT = new Set(['/auth/login', '/auth/signup', '/auth/refresh'])

function isPublicAuthPath(path) {
  return AUTH_RETRY_EXEMPT.has(path)
}

function parsePayload(response) {
  const contentType = response.headers.get('content-type') || ''
  if (response.status === 204) return Promise.resolve(null)
  if (contentType.includes('application/json')) {
    return response.json().catch(() => null)
  }
  return response.text().catch(() => '').then((text) => (text ? { message: text } : null))
}

function errorFromResponse(response, payload) {
  const payloadMessage =
    typeof payload?.message === 'string'
      ? payload.message
      : typeof payload?.error === 'string'
        ? payload.error
        : null

  return new ApiError(payloadMessage || `Request failed with status ${response.status}.`, {
    status: response.status,
    code: typeof payload?.code === 'string' ? payload.code : 'API_ERROR',
    details: payload,
  })
}

/**
 * Thin fetch wrapper for the Express API. Every service file goes through here.
 * Access tokens are read from the in-memory auth store and sent as a Bearer
 * header. Cookie-authenticated mutations echo the double-submit CSRF token.
 * A 401 triggers one shared refresh attempt and at most one retry.
 */
export async function apiRequest(path, options = {}) {
  const baseUrl = getApiBaseUrl()

  if (!baseUrl) {
    throw new ApiError(
      'The score API is not configured. Add NEXT_PUBLIC_API_URL to connect your Express API.',
      { code: 'API_NOT_CONFIGURED' },
    )
  }

  const {
    method = 'GET',
    body,
    headers,
    cookie,
    cache = 'no-store',
    timeoutMs = DEFAULT_TIMEOUT_MS,
    signal,
    auth = true,
    retryAuth = true,
    csrf = true,
  } = options

  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const upperMethod = method.toUpperCase()

  async function execute(isRetry) {
    const requestHeaders = {
      Accept: 'application/json',
      ...headers,
    }

    if (body !== undefined) {
      requestHeaders['Content-Type'] = 'application/json'
    }

    if (auth) {
      const token = getAccessToken()
      if (token) requestHeaders.Authorization = `Bearer ${token}`
    }

    if (MUTATING_METHODS.has(upperMethod) && csrf) {
      const csrfToken = await ensureCsrfToken()
      requestHeaders[csrfToken.headerName] = csrfToken.token
    }

    if (cookie && typeof window === 'undefined') {
      requestHeaders.Cookie = cookie
    }

    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)
    const abortFromCaller = () => controller.abort()

    if (signal) {
      if (signal.aborted) {
        controller.abort()
      } else {
        signal.addEventListener('abort', abortFromCaller, { once: true })
      }
    }

    try {
      let response
      try {
        response = await fetch(`${baseUrl}${normalizedPath}`, {
          method: upperMethod,
          headers: requestHeaders,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          credentials: 'include',
          cache,
          signal: controller.signal,
        })
      } catch (error) {
        if (error?.name === 'AbortError') {
          throw new ApiError('The request timed out. Please try again.', {
            code: 'TIMEOUT',
            cause: error,
          })
        }
        throw new ApiError('Unable to reach the score service. Check your connection and try again.', {
          code: 'NETWORK_ERROR',
          cause: error,
        })
      }

      const payload = await parsePayload(response)

      if (response.status === 401 && auth && retryAuth && !isRetry && typeof window !== 'undefined' && !isPublicAuthPath(normalizedPath)) {
        await refreshAccessToken()
        return execute(true)
      }

      if (response.status === 403 && csrf && payload?.code === 'CSRF_TOKEN_INVALID' && !isRetry) {
        resetCsrfToken()
        return execute(true)
      }

      if (!response.ok) {
        throw errorFromResponse(response, payload)
      }

      return payload
    } finally {
      clearTimeout(timeout)
      if (signal) {
        signal.removeEventListener('abort', abortFromCaller)
      }
    }
  }

  return execute(false)
}
