const trimTrailingSlashes = (value) => (typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '')

export const siteConfig = {
  name: 'Krikbuzz Live',
  shortName: 'Krikbuzz',
  description: 'Cricket, in full voice.',
}

export function getApiBaseUrl() {
  return trimTrailingSlashes(process.env.NEXT_PUBLIC_API_URL)
}

export function getWebSocketUrl() {
  const override = trimTrailingSlashes(process.env.NEXT_PUBLIC_WS_URL)
  if (override) {
    const url = new URL(override)
    if (url.protocol === 'http:') url.protocol = 'ws:'
    if (url.protocol === 'https:') url.protocol = 'wss:'
    if (url.protocol !== 'ws:' && url.protocol !== 'wss:') {
      throw new Error('NEXT_PUBLIC_WS_URL must use ws://, wss://, http://, or https://.')
    }
    if (!url.pathname || url.pathname === '/') url.pathname = '/ws'
    return url.toString().replace(/\/$/, '')
  }

  const apiBase = getApiBaseUrl()
  if (!apiBase) return ''

  const url = new URL(apiBase)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  url.pathname = url.pathname.replace(/\/api\/?$/, '').replace(/\/$/, '') + '/ws'
  url.search = ''
  url.hash = ''
  return url.toString()
}

export function isDevelopmentMockEnabled() {
  if (process.env.NODE_ENV === 'production') {
    return false
  }

  const flag = (process.env.NEXT_PUBLIC_USE_DEV_DATA || '').toLowerCase()

  if (flag === 'false') {
    return false
  }

  if (flag === 'true') {
    return true
  }

  return !getApiBaseUrl()
}
