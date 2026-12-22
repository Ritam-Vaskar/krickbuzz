import { ApiError } from './api-error'

function unwrapData(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    !Array.isArray(payload) &&
    Object.prototype.hasOwnProperty.call(payload, 'data')
  ) {
    return payload.data
  }

  return payload
}

export function readCollection(payload, label, keys = []) {
  const value = unwrapData(payload)

  if (Array.isArray(value)) {
    return value
  }

  if (value && typeof value === 'object') {
    for (const key of keys) {
      if (Array.isArray(value[key])) {
        return value[key]
      }
    }
  }

  throw new ApiError(`Unexpected response while loading ${label}.`, {
    code: 'INVALID_RESPONSE',
  })
}

export function readEntity(payload, label, keys = []) {
  const value = unwrapData(payload)

  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of keys) {
      const nested = value[key]
      if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
        return nested
      }
    }

    return value
  }

  throw new ApiError(`Unexpected response while loading ${label}.`, {
    code: 'INVALID_RESPONSE',
  })
}
