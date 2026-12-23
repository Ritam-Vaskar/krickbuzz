import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import { z } from 'zod'
import {
  isDurationString,
  parseDurationToMilliseconds,
  parseDurationToSeconds,
} from '../utils/time.js'
import { OUTCOME_KEYS } from '../simulator/distribution.js'

const moduleDir = path.dirname(fileURLToPath(import.meta.url))

dotenv.config({ path: path.resolve(moduleDir, '../../.env'), quiet: true })

const emptyToUndefined = (value) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value

const optionalString = (schema) => z.preprocess(emptyToUndefined, schema.optional())

const booleanString = () =>
  z.preprocess(emptyToUndefined, z.enum(['true', 'false']).transform((value) => value === 'true').optional())

const cookieNameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,48}$/, 'must be 1-48 letters, numbers, hyphens or underscores')

const durationSchema = (fallback) =>
  z
    .string()
    .trim()
    .default(fallback)
    .refine(isDurationString, 'must be a duration such as 30s, 15m, 1h or 1d')

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).max(255).default('0.0.0.0'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(20).default(0),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'is required')
      .refine((value) => /^postgres(ql)?:\/\//.test(value), 'must be a postgresql:// connection URL'),
    REDIS_URL: z
      .string()
      .trim()
      .min(1, 'is required')
      .refine((value) => /^rediss?:\/\//.test(value), 'must be a redis:// or rediss:// connection URL'),
    KAFKA_BROKERS: z.string().trim().min(1).default('localhost:9092'),
    KAFKA_CLIENT_ID: z.string().trim().min(1).max(128).default('krikbuzz-api'),
    KAFKA_RETRIES: z.coerce.number().int().min(0).max(20).default(5),
    KAFKA_RETRY_INITIAL_MS: z.coerce.number().int().min(50).max(30000).default(300),
    KAFKA_OUTBOX_POLL_MS: z.coerce.number().int().min(50).max(60000).default(500),
    KAFKA_OUTBOX_BATCH_SIZE: z.coerce.number().int().min(1).max(500).default(50),
    KAFKA_OUTBOX_LEASE_MS: z.coerce.number().int().min(1000).max(300000).default(30000),
    KAFKA_CONSUMER_RETRIES: z.coerce.number().int().min(0).max(20).default(5),
    KAFKA_TOPIC_PARTITIONS: z.coerce.number().int().min(1).max(256).default(12),
    KAFKA_REPLICATION_FACTOR: z.coerce.number().int().min(1).max(10).default(1),
    KAFKA_GROUP_PREFIX: z.string().trim().min(1).max(64).default('krikbuzz'),

    // JWT_ACCESS_SECRET is the canonical name; JWT_SECRET remains supported for
    // existing deployments. At least one is required (validated below).
    JWT_ACCESS_SECRET: optionalString(
      z.string().min(32, 'must be at least 32 characters (generate with: openssl rand -base64 48)'),
    ),
    JWT_SECRET: optionalString(
      z.string().min(32, 'must be at least 32 characters (generate with: openssl rand -base64 48)'),
    ),
    JWT_ISSUER: z.string().trim().min(1).max(128).default('krikbuzz-api'),
    JWT_AUDIENCE: z.string().trim().min(1).max(128).default('krikbuzz-web'),
    // ACCESS_TOKEN_TTL is canonical (default 10m); JWT_ACCESS_TTL is a legacy alias.
    ACCESS_TOKEN_TTL: optionalString(durationSchema('10m')),
    JWT_ACCESS_TTL: optionalString(durationSchema('10m')),
    // REFRESH_TOKEN_TTL is canonical (default 7d, capped at 30d); legacy days alias kept.
    REFRESH_TOKEN_TTL: optionalString(durationSchema('7d')),
    REFRESH_TOKEN_TTL_DAYS: optionalString(z.coerce.number().int().min(1).max(30)),
    SESSION_INACTIVITY_TTL: durationSchema('7d'),
    SESSION_CLEANUP_INTERVAL: durationSchema('1h'),

    FRONTEND_URL: optionalString(z.string().trim().min(1)),
    CORS_ORIGINS: optionalString(z.string().trim().min(1)),

    ACCESS_COOKIE_NAME: cookieNameSchema.default('kb_access_token'),
    REFRESH_COOKIE_NAME: cookieNameSchema.default('kb_refresh_token'),
    CSRF_COOKIE_NAME: cookieNameSchema.default('kb_csrf_token'),
    CSRF_HEADER_NAME: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{1,48}$/, 'must be a lowercase header name such as x-csrf-token')
      .default('x-csrf-token'),
    REFRESH_COOKIE_PATH: z
      .string()
      .trim()
      .regex(/^\/[A-Za-z0-9/_-]*$/, 'must be an absolute path such as /api/auth')
      .default('/api/auth'),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_SECURE: booleanString(),
    COOKIE_DOMAIN: optionalString(
      z
        .string()
        .trim()
        .max(253)
        .regex(/^\.?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i, 'must be a domain such as .krikbuzz.live'),
    ),

    RATE_LIMIT_WINDOW: durationSchema('1m'),
    RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100000).default(300),
    AUTH_RATE_LIMIT_WINDOW: durationSchema('15m'),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(10000).default(20),

    CHAT_RATE_LIMIT_WINDOW: durationSchema('10s'),
    CHAT_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(1000).default(5),
    CHAT_HISTORY_LIMIT: z.coerce.number().int().min(1).max(100).default(50),
    CHAT_MODERATION_MODEL: z.string().trim().min(3).max(128).default('openai/gpt-4o-mini'),
    CHAT_MODERATION_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(6000),

    LLM_API_KEY: optionalString(z.string().trim().min(1).max(4096)),
    LLM_PROVIDER_BASE_URL: z
      .string()
      .trim()
      .url('must be a valid HTTP(S) base URL')
      .default('https://api.openai.com/v1'),
    LLM_MODEL: z.string().trim().min(1).max(128).default('gpt-4o-mini'),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(60000).default(8000),
    LLM_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(64).max(2000).default(300),
    AI_PROMPT_VERSION: z.string().trim().min(1).max(40).default('1'),

    VAPID_PUBLIC_KEY: optionalString(z.string().trim().min(1).max(256)),
    VAPID_PRIVATE_KEY: optionalString(z.string().trim().min(1).max(256)),
    VAPID_SUBJECT: z
      .string()
      .trim()
      .regex(/^(https:\/\/|mailto:).+$/, 'must be an https URL or mailto address')
      .default('mailto:admin@example.com'),

    WS_PATH: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^\/[A-Za-z0-9/_-]*$/, 'must be an absolute path such as /ws')
      .refine((value) => value !== '/', "must not be '/'")
      .default('/ws'),
    WS_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(100).max(120000).default(30000),
    WS_TICKET_TTL_SECONDS: z.coerce.number().int().min(15).max(60).default(45),
    WS_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(100000).default(2000),
    WS_MAX_CONNECTIONS_PER_IP: z.coerce.number().int().min(1).max(10000).default(100),
    WS_MAX_MESSAGE_BYTES: z.coerce.number().int().min(64).max(1048576).default(8192),
    WS_MAX_BUFFERED_BYTES: z.coerce.number().int().min(64).max(67108864).default(1048576),
    WS_MAX_BUFFERED_EVENTS: z.coerce.number().int().min(1).max(100000).default(5000),
    WS_REPLAY_PAGE_SIZE: z.coerce.number().int().min(1).max(10000).default(500),
    WS_SLOW_CLIENT_CLOSE_MS: z.coerce.number().int().min(10).max(120000).default(5000),
    WS_MONITOR_INTERVAL_MS: z.coerce.number().int().min(0).max(600000).default(30000),
    REALTIME_CHANNEL: z.string().trim().min(1).max(128).default('krikbuzz:realtime'),
    EVENT_BUS_STREAM_PREFIX: z.string().trim().min(1).max(128).default('krikbuzz:events'),
    EVENT_BUS_CONSUMER_GROUP: z.string().trim().min(1).max(64).default('krikbuzz-workers'),

    // Live match simulator: at most one delivery every three seconds (interval <= 3000 ms).
    SIMULATOR_INTERVAL_MS: z.coerce.number().int().min(100).max(3000).default(2000),
    SIMULATOR_LOCK_TTL_MS: z.coerce.number().int().min(1000).max(60000).default(10000),
    SIMULATOR_DISTRIBUTION: optionalString(z.string().trim().min(2).max(2000)),

    // Optional live external cricket data provider (e.g. cricapi or custom REST).
    CRICKET_PROVIDER: z.enum(['disabled', 'cricapi', 'custom']).default('disabled'),
    CRICKET_PROVIDER_BASE_URL: z
      .string()
      .trim()
      .url('must be a valid HTTP(S) base URL')
      .default('https://api.cricapi.com/v1'),
    CRICKET_PROVIDER_API_KEY: optionalString(z.string().trim().min(1).max(512)),
    CRICKET_PROVIDER_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
    CRICKET_PROVIDER_FIXTURE_SYNC_MS: z.coerce.number().int().min(10000).max(86400000).default(300000),
    CRICKET_PROVIDER_POLL_MS: z.coerce.number().int().min(3000).max(60000).default(5000),
  })
  .superRefine((value, ctx) => {
    const isProduction = value.NODE_ENV === 'production'
    const secureCookies = value.COOKIE_SECURE ?? isProduction

    if (!value.JWT_ACCESS_SECRET && !value.JWT_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_ACCESS_SECRET'],
        message: 'is required (or set the legacy JWT_SECRET). Generate with: openssl rand -base64 48',
      })
    }

    const brokers = value.KAFKA_BROKERS.split(',').map((broker) => broker.trim())
    if (
      brokers.some(
        (broker) =>
          !/^(?:\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):[0-9]{1,5}$/.test(broker) ||
          Number(broker.slice(broker.lastIndexOf(':') + 1)) > 65535,
      )
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['KAFKA_BROKERS'],
        message: 'must be a comma-separated list of host:port brokers.',
      })
    }

    if (Boolean(value.VAPID_PUBLIC_KEY) !== Boolean(value.VAPID_PRIVATE_KEY)) {
      ctx.addIssue({
        code: 'custom',
        path: ['VAPID_PUBLIC_KEY'],
        message: 'VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY must be configured together.',
      })
    }
    if (
      value.VAPID_PUBLIC_KEY &&
      value.VAPID_SUBJECT === 'mailto:admin@example.com'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['VAPID_SUBJECT'],
        message: 'must be set to a real operator contact when VAPID keys are configured.',
      })
    }

    if (value.COOKIE_SAME_SITE === 'none' && !secureCookies) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SAME_SITE'],
        message: 'SameSite=None requires COOKIE_SECURE=true (browsers reject Secure-less SameSite=None cookies).',
      })
    }

    const refreshTtl = resolveRefreshTtlSeconds(value)
    if (refreshTtl > 30 * 24 * 60 * 60) {
      ctx.addIssue({
        code: 'custom',
        path: [value.REFRESH_TOKEN_TTL ? 'REFRESH_TOKEN_TTL' : 'REFRESH_TOKEN_TTL_DAYS'],
        message: 'refresh token lifetime must not exceed 30 days.',
      })
    }

    if (value.SESSION_INACTIVITY_TTL && refreshTtl > 0) {
      const inactivity = parseDurationToSeconds(value.SESSION_INACTIVITY_TTL)
      if (inactivity > refreshTtl) {
        ctx.addIssue({
          code: 'custom',
          path: ['SESSION_INACTIVITY_TTL'],
          message: 'must not exceed the refresh token lifetime.',
        })
      }
    }

    for (const [key, raw] of [
      ['CORS_ORIGINS', value.CORS_ORIGINS],
      ['FRONTEND_URL', value.FRONTEND_URL],
    ]) {
      if (raw === undefined) continue
      try {
        parseOriginList(raw)
      } catch (error) {
        ctx.addIssue({ code: 'custom', path: [key], message: error.message })
      }
    }

    if (isProduction && !value.CORS_ORIGINS && !value.FRONTEND_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['FRONTEND_URL'],
        message: 'must list at least one explicit frontend origin in production (or set CORS_ORIGINS).',
      })
    }

    if (value.SIMULATOR_DISTRIBUTION) {
      try {
        const parsed = JSON.parse(value.SIMULATOR_DISTRIBUTION)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new Error('must be a JSON object of outcome weights.')
        }
        for (const [key, weight] of Object.entries(parsed)) {
          if (!OUTCOME_KEYS.includes(key)) {
            throw new Error(`unknown outcome "${key}". Allowed: ${OUTCOME_KEYS.join(', ')}.`)
          }
          if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0) {
            throw new Error(`weight for "${key}" must be a non-negative number.`)
          }
        }
      } catch (error) {
        ctx.addIssue({
          code: 'custom',
          path: ['SIMULATOR_DISTRIBUTION'],
          message: error.message,
        })
      }
    }
  })

function parseOriginList(raw) {
  const entries = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)

  if (entries.length === 0) {
    throw new Error('must contain at least one origin (comma-separated).')
  }

  const origins = []
  for (const entry of entries) {
    if (entry === '*') {
      throw new Error('wildcard origins are not allowed; list explicit origins such as https://krikbuzz.live.')
    }

    let url
    try {
      url = new URL(entry)
    } catch {
      throw new Error(`"${entry}" is not a valid URL.`)
    }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`"${entry}" must use http or https.`)
    }
    if (url.username || url.password) {
      throw new Error(`"${entry}" must not include credentials.`)
    }
    if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
      throw new Error(`"${entry}" must be an origin only (no path, query or fragment), e.g. ${url.origin}.`)
    }

    origins.push(url.origin)
  }

  return [...new Set(origins)]
}

function resolveRefreshTtlSeconds(parsed) {
  if (parsed.REFRESH_TOKEN_TTL) return parseDurationToSeconds(parsed.REFRESH_TOKEN_TTL)
  if (parsed.REFRESH_TOKEN_TTL_DAYS) return Number(parsed.REFRESH_TOKEN_TTL_DAYS) * 24 * 60 * 60
  return parseDurationToSeconds('7d')
}

function resolveCorsOrigins(parsed, isProduction) {
  const origins = []
  for (const raw of [parsed.FRONTEND_URL, parsed.CORS_ORIGINS]) {
    if (!raw) continue
    origins.push(...parseOriginList(raw))
  }
  if (origins.length > 0) return [...new Set(origins)]
  return isProduction ? [] : ['http://localhost:3000']
}

function toConfig(parsed) {
  const isProduction = parsed.NODE_ENV === 'production'
  const corsOrigins = resolveCorsOrigins(parsed, isProduction)
  const refreshTokenTtlSeconds = resolveRefreshTtlSeconds(parsed)
  const accessTtlRaw = parsed.ACCESS_TOKEN_TTL ?? parsed.JWT_ACCESS_TTL ?? '10m'
  const accessTtlSeconds = parseDurationToSeconds(accessTtlRaw)
  const inactivityTtlSeconds = parseDurationToSeconds(parsed.SESSION_INACTIVITY_TTL)

  return Object.freeze({
    nodeEnv: parsed.NODE_ENV,
    isProduction,
    isDevelopment: parsed.NODE_ENV === 'development',
    isTest: parsed.NODE_ENV === 'test',
    host: parsed.HOST,
    port: parsed.PORT,
    trustProxyHops: parsed.TRUST_PROXY_HOPS,
    logLevel: parsed.LOG_LEVEL,
    shutdownTimeoutMs: parsed.SHUTDOWN_TIMEOUT_MS,
    databaseUrl: parsed.DATABASE_URL,
    redisUrl: parsed.REDIS_URL,
    kafka: Object.freeze({
      brokers: Object.freeze(parsed.KAFKA_BROKERS.split(',').map((broker) => broker.trim())),
      clientId: parsed.KAFKA_CLIENT_ID,
      retries: parsed.KAFKA_RETRIES,
      retryInitialMs: parsed.KAFKA_RETRY_INITIAL_MS,
      outboxPollMs: parsed.KAFKA_OUTBOX_POLL_MS,
      outboxBatchSize: parsed.KAFKA_OUTBOX_BATCH_SIZE,
      outboxLeaseMs: parsed.KAFKA_OUTBOX_LEASE_MS,
      consumerRetries: parsed.KAFKA_CONSUMER_RETRIES,
      topicPartitions: parsed.KAFKA_TOPIC_PARTITIONS,
      replicationFactor: parsed.KAFKA_REPLICATION_FACTOR,
      groupPrefix: parsed.KAFKA_GROUP_PREFIX,
    }),
    corsOrigins: Object.freeze(corsOrigins),
    jwt: Object.freeze({
      secret: parsed.JWT_ACCESS_SECRET ?? parsed.JWT_SECRET,
      issuer: parsed.JWT_ISSUER,
      audience: parsed.JWT_AUDIENCE,
      accessTtlSeconds,
    }),
    refreshTokenTtlSeconds,
    session: Object.freeze({
      inactivityTtlSeconds,
      cleanupIntervalMs: parseDurationToMilliseconds(parsed.SESSION_CLEANUP_INTERVAL),
    }),
    cookies: Object.freeze({
      accessName: parsed.ACCESS_COOKIE_NAME,
      refreshName: parsed.REFRESH_COOKIE_NAME,
      csrfName: parsed.CSRF_COOKIE_NAME,
      csrfHeaderName: parsed.CSRF_HEADER_NAME,
      refreshPath: parsed.REFRESH_COOKIE_PATH,
      sameSite: parsed.COOKIE_SAME_SITE,
      secure: parsed.COOKIE_SECURE ?? isProduction,
      domain: parsed.COOKIE_DOMAIN ?? null,
    }),
    rateLimit: Object.freeze({
      windowMs: parseDurationToMilliseconds(parsed.RATE_LIMIT_WINDOW),
      max: parsed.RATE_LIMIT_MAX,
      authWindowMs: parseDurationToMilliseconds(parsed.AUTH_RATE_LIMIT_WINDOW),
      authMax: parsed.AUTH_RATE_LIMIT_MAX,
    }),
    chat: Object.freeze({
      rateLimitWindowMs: parseDurationToMilliseconds(parsed.CHAT_RATE_LIMIT_WINDOW),
      rateLimitMax: parsed.CHAT_RATE_LIMIT_MAX,
      historyLimit: parsed.CHAT_HISTORY_LIMIT,
      moderationModel: parsed.CHAT_MODERATION_MODEL,
      moderationTimeoutMs: parsed.CHAT_MODERATION_TIMEOUT_MS,
    }),
    ai: Object.freeze({
      apiKey: parsed.LLM_API_KEY ?? null,
      baseUrl: parsed.LLM_PROVIDER_BASE_URL.replace(/\/+$/, ''),
      model: parsed.LLM_MODEL,
      timeoutMs: parsed.LLM_TIMEOUT_MS,
      maxOutputTokens: parsed.LLM_MAX_OUTPUT_TOKENS,
      promptVersion: parsed.AI_PROMPT_VERSION,
    }),
    push: Object.freeze({
      publicKey: parsed.VAPID_PUBLIC_KEY ?? null,
      privateKey: parsed.VAPID_PRIVATE_KEY ?? null,
      subject: parsed.VAPID_SUBJECT,
    }),
    ws: Object.freeze({
      path: parsed.WS_PATH,
      heartbeatIntervalMs: parsed.WS_HEARTBEAT_INTERVAL_MS,
      ticketTtlSeconds: parsed.WS_TICKET_TTL_SECONDS,
      maxConnections: parsed.WS_MAX_CONNECTIONS,
      maxConnectionsPerIp: parsed.WS_MAX_CONNECTIONS_PER_IP,
      maxMessageBytes: parsed.WS_MAX_MESSAGE_BYTES,
      maxBufferedBytes: parsed.WS_MAX_BUFFERED_BYTES,
      maxBufferedEvents: parsed.WS_MAX_BUFFERED_EVENTS,
      replayPageSize: parsed.WS_REPLAY_PAGE_SIZE,
      slowClientCloseMs: parsed.WS_SLOW_CLIENT_CLOSE_MS,
      monitorIntervalMs: parsed.WS_MONITOR_INTERVAL_MS,
      realtimeChannel: parsed.REALTIME_CHANNEL,
    }),
    events: Object.freeze({
      streamPrefix: parsed.EVENT_BUS_STREAM_PREFIX,
      consumerGroup: parsed.EVENT_BUS_CONSUMER_GROUP,
    }),
    simulator: Object.freeze({
      intervalMs: parsed.SIMULATOR_INTERVAL_MS,
      lockTtlMs: parsed.SIMULATOR_LOCK_TTL_MS,
      distribution: parsed.SIMULATOR_DISTRIBUTION ?? null,
    }),
    cricketProvider: Object.freeze({
      provider: parsed.CRICKET_PROVIDER,
      baseUrl: parsed.CRICKET_PROVIDER_BASE_URL.replace(/\/+$/, ''),
      apiKey: parsed.CRICKET_PROVIDER_API_KEY ?? null,
      timeoutMs: parsed.CRICKET_PROVIDER_TIMEOUT_MS,
      fixtureSyncMs: parsed.CRICKET_PROVIDER_FIXTURE_SYNC_MS,
      pollMs: parsed.CRICKET_PROVIDER_POLL_MS,
    }),
  })
}

export function parseEnv(source = process.env) {
  const result = envSchema.safeParse(source)
  if (!result.success) {
    const lines = result.error.issues.map(
      (issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`,
    )
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`)
  }
  return toConfig(result.data)
}

export const env = parseEnv(process.env)

export const isProduction = env.isProduction
export const isDevelopment = env.isDevelopment
export const isTest = env.isTest
