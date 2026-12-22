import { env } from '../config/env.js'

const LEVELS = Object.freeze({ debug: 10, info: 20, warn: 30, error: 40, silent: Infinity })
const REDACTED = '[REDACTED]'
const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|cookie|authorization|api[-_]?key|credential)/i
const MAX_DEPTH = 6
const MAX_ARRAY_ITEMS = 50

function defaultWrite(levelName, line) {
  const stream = levelName === 'warn' || levelName === 'error' ? process.stderr : process.stdout
  stream.write(`${line}\n`)
}

function serializeError(error, seen) {
  if (seen.has(error)) return '[CIRCULAR]'
  seen.add(error)

  const serialized = { name: error.name, message: error.message }
  if (error.code !== undefined) serialized.code = error.code
  if (error.status !== undefined) serialized.status = error.status
  if (error.stack) serialized.stack = error.stack
  if (error.cause !== undefined) serialized.cause = redactValue(error.cause, 1, seen)
  return serialized
}

function redactValue(value, depth, seen) {
  if (value === null || typeof value !== 'object') {
    return typeof value === 'bigint' ? value.toString() : value
  }
  if (value instanceof Error) return serializeError(value, seen)
  if (value instanceof Date) return value.toISOString()
  if (depth >= MAX_DEPTH) return '[MAX_DEPTH]'
  if (seen.has(value)) return '[CIRCULAR]'

  seen.add(value)

  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => redactValue(item, depth + 1, seen))
  }

  const result = {}
  for (const [key, nested] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactValue(nested, depth + 1, seen)
  }
  return result
}

export function createLogger({ level = env.logLevel, bindings = {}, write = defaultWrite } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info

  function emit(levelName, message, fields) {
    if (LEVELS[levelName] < threshold) return

    const entry = {
      timestamp: new Date().toISOString(),
      level: levelName,
      message: String(message),
    }
    const merged = { ...bindings, ...(fields ?? {}) }
    const seen = new WeakSet()

    for (const [key, value] of Object.entries(merged)) {
      if (value === undefined) continue
      entry[key] = SENSITIVE_KEY_PATTERN.test(key) ? REDACTED : redactValue(value, 1, seen)
    }

    write(levelName, JSON.stringify(entry))
  }

  return {
    debug(message, fields) {
      emit('debug', message, fields)
    },
    info(message, fields) {
      emit('info', message, fields)
    },
    warn(message, fields) {
      emit('warn', message, fields)
    },
    error(message, fields) {
      emit('error', message, fields)
    },
    child(extraBindings) {
      return createLogger({ level, bindings: { ...bindings, ...extraBindings }, write })
    },
  }
}

export const logger = createLogger()
