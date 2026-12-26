export function sanitizeNextPath(next) {
  if (typeof next !== 'string') return null
  const trimmed = next.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null
  }
  return trimmed
}

export function buildAuthHref(authPath, nextPath) {
  const safeNext = sanitizeNextPath(nextPath)
  if (!safeNext) return authPath
  return `${authPath}?next=${encodeURIComponent(safeNext)}`
}

export function getCurrentRelativeUrl(overrideParams = {}) {
  if (typeof window === 'undefined') return '/'
  const url = new URL(window.location.href)
  for (const [key, value] of Object.entries(overrideParams)) {
    if (value === null || value === undefined || value === '') {
      url.searchParams.delete(key)
    } else {
      url.searchParams.set(key, String(value))
    }
  }
  return `${url.pathname}${url.search}${url.hash}`
}
