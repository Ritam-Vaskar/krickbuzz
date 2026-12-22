import { env } from './env.js'

export const COOKIE_NAMES = Object.freeze({
  access: env.cookies.accessName,
  refresh: env.cookies.refreshName,
  csrf: env.cookies.csrfName,
})

function baseCookieOptions() {
  const options = {
    secure: env.cookies.secure,
    sameSite: env.cookies.sameSite,
  }
  if (env.cookies.domain) options.domain = env.cookies.domain
  return options
}

export function accessCookieOptions() {
  return {
    ...baseCookieOptions(),
    httpOnly: true,
    path: '/',
    maxAge: env.jwt.accessTtlSeconds * 1000,
  }
}

export function refreshCookieOptions() {
  return {
    ...baseCookieOptions(),
    httpOnly: true,
    path: env.cookies.refreshPath,
    maxAge: env.refreshTokenTtlSeconds * 1000,
  }
}

// Readable by the frontend on purpose: the double-submit pattern requires JS
// to echo this value back in the CSRF header. It is not a credential.
export function csrfCookieOptions() {
  return {
    ...baseCookieOptions(),
    httpOnly: false,
    path: '/',
    maxAge: env.refreshTokenTtlSeconds * 1000,
  }
}

export function clearedCookieOptions(path) {
  return {
    ...baseCookieOptions(),
    path,
  }
}
