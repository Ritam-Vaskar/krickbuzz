const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

function parseSetCookie(raw) {
  const [pair, ...attributes] = raw.split(';')
  const separator = pair.indexOf('=')
  if (separator === -1) return null
  const name = pair.slice(0, separator).trim()
  const value = pair.slice(separator + 1).trim()
  const expired =
    attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute)) ||
    attributes.some((attribute) => /^\s*expires=thu, 01 jan 1970/i.test(attribute))
  return { name, value, attributes, expired }
}

export class TestClient {
  constructor(baseUrl, { origin = 'http://localhost:3000' } = {}) {
    this.baseUrl = baseUrl
    this.origin = origin
    this.cookies = new Map()
    this.accessToken = null
    this.csrf = null
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  getCookie(name) {
    return this.cookies.get(name) ?? null
  }

  setCookie(name, value) {
    this.cookies.set(name, value)
  }

  deleteCookie(name) {
    this.cookies.delete(name)
  }

  copyCookiesTo(client) {
    for (const [name, value] of this.cookies) client.cookies.set(name, value)
    return client
  }

  storeCookies(response) {
    const setCookies = response.headers.getSetCookie?.() ?? []
    for (const raw of setCookies) {
      const parsed = parseSetCookie(raw)
      if (!parsed) continue
      if (parsed.expired) this.cookies.delete(parsed.name)
      else this.cookies.set(parsed.name, parsed.value)
    }
    return setCookies
  }

  async ensureCsrf() {
    if (this.csrf) return this.csrf
    const result = await this.rawRequest('GET', '/api/csrf-token', { skipCsrf: true, auth: false })
    const payload = result.body
    const data = payload?.data ?? payload
    this.csrf = { token: data.csrfToken, headerName: data.headerName }
    return this.csrf
  }

  async rawRequest(method, path, options = {}) {
    const {
      body,
      headers = {},
      origin = this.origin,
      auth = true,
      skipCsrf = false,
      csrf = true,
      bearer,
    } = options

    const requestHeaders = { Accept: 'application/json', ...headers }

    if (origin) requestHeaders.Origin = origin
    if (body !== undefined) requestHeaders['Content-Type'] = 'application/json'
    if (auth) {
      const token = bearer ?? this.accessToken
      if (token) requestHeaders.Authorization = `Bearer ${token}`
    }

    if (MUTATING_METHODS.has(method.toUpperCase()) && csrf && !skipCsrf) {
      const csrfToken = await this.ensureCsrf()
      requestHeaders[csrfToken.headerName] = csrfToken.token
    }

    const cookie = this.cookieHeader()
    if (cookie) requestHeaders.Cookie = cookie

    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: requestHeaders,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })

    const setCookies = this.storeCookies(response)
    const contentType = response.headers.get('content-type') ?? ''
    let parsedBody = null
    if (response.status !== 204) {
      if (contentType.includes('application/json')) {
        parsedBody = await response.json().catch(() => null)
      } else {
        parsedBody = await response.text().catch(() => null)
      }
    }

    return { status: response.status, body: parsedBody, headers: response.headers, setCookies }
  }

  request(method, path, options = {}) {
    return this.rawRequest(method, path, options)
  }

  get(path, options = {}) {
    return this.rawRequest('GET', path, options)
  }

  post(path, options = {}) {
    return this.rawRequest('POST', path, options)
  }

  patch(path, options = {}) {
    return this.rawRequest('PATCH', path, options)
  }

  delete(path, options = {}) {
    return this.rawRequest('DELETE', path, options)
  }

  async signup({ name = 'Test Fan', email, password = 'CorrectHorse42' } = {}) {
    const response = await this.post('/api/auth/signup', { body: { name, email, password } })
    if (response.status === 201 && response.body?.token) {
      this.accessToken = response.body.token
    }
    return response
  }

  async login({ email, password = 'CorrectHorse42' } = {}) {
    const response = await this.post('/api/auth/login', { body: { email, password } })
    if (response.status === 200 && response.body?.token) {
      this.accessToken = response.body.token
    }
    return response
  }

  async refresh() {
    const response = await this.post('/api/auth/refresh')
    if (response.status === 200 && response.body?.token) {
      this.accessToken = response.body.token
    }
    return response
  }
}
