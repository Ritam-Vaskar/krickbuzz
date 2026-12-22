const trimTrailingSlashes = (value) => (typeof value === 'string' ? value.trim().replace(/\/+$/, '') : '')

export const siteConfig = {
  name: 'Krikbuzz Live',
  shortName: 'Krikbuzz',
  description: 'Cricket, in full voice.',
}

export function getApiBaseUrl() {
  return trimTrailingSlashes(process.env.NEXT_PUBLIC_API_URL)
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
