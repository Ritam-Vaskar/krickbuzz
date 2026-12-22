export function parseCookieHeader(header) {
  const cookies = {}
  if (typeof header !== 'string' || header.length === 0) return cookies

  for (const part of header.split(';')) {
    const separatorIndex = part.indexOf('=')
    if (separatorIndex === -1) continue

    const name = part.slice(0, separatorIndex).trim()
    if (!name) continue

    let value = part.slice(separatorIndex + 1).trim()
    if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
      value = value.slice(1, -1)
    }

    try {
      cookies[name] = decodeURIComponent(value)
    } catch {
      cookies[name] = value
    }
  }

  return cookies
}
