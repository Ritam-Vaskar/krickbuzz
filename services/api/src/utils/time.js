const DURATION_PATTERN = /^(\d+)(s|m|h|d)$/
const UNIT_SECONDS = Object.freeze({ s: 1, m: 60, h: 3600, d: 86400 })

export function parseDurationToSeconds(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Duration must be a string such as "15m".')
  }

  const match = DURATION_PATTERN.exec(value.trim())
  if (!match) {
    throw new RangeError(`Invalid duration "${value}". Use a positive integer followed by s, m, h or d.`)
  }

  const total = Number(match[1]) * UNIT_SECONDS[match[2]]
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new RangeError(`Duration "${value}" must be greater than zero.`)
  }

  return total
}

export function parseDurationToMilliseconds(value) {
  return parseDurationToSeconds(value) * 1000
}

export function isDurationString(value) {
  if (typeof value !== 'string' || value.trim() === '') return false
  try {
    parseDurationToSeconds(value)
    return true
  } catch {
    return false
  }
}

export function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}
