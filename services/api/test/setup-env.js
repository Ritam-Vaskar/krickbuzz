process.env.NODE_ENV = 'test'
process.env.HOST = '127.0.0.1'
process.env.PORT = process.env.PORT || '4001'
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent'

process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ||
  'postgresql://krikbuzz:krikbuzz_dev_password@127.0.0.1:5432/krikbuzz_test?schema=public'
process.env.REDIS_URL = process.env.TEST_REDIS_URL || 'redis://:krikbuzz_dev_password@127.0.0.1:6379/1'

process.env.JWT_ACCESS_SECRET = 'integration-test-access-secret-'.padEnd(48, 'x')
delete process.env.JWT_SECRET
process.env.JWT_ISSUER = 'krikbuzz-api'
process.env.JWT_AUDIENCE = 'krikbuzz-web'
process.env.ACCESS_TOKEN_TTL = '10m'
process.env.REFRESH_TOKEN_TTL = '7d'
delete process.env.JWT_ACCESS_TTL
delete process.env.REFRESH_TOKEN_TTL_DAYS
process.env.SESSION_INACTIVITY_TTL = '7d'
process.env.SESSION_CLEANUP_INTERVAL = '1h'

process.env.FRONTEND_URL = 'http://localhost:3000'
process.env.CORS_ORIGINS = 'http://localhost:3000'
process.env.COOKIE_SECURE = 'false'
process.env.COOKIE_SAME_SITE = 'lax'
process.env.WS_TICKET_TTL_SECONDS = '45'
process.env.WS_PATH = '/ws'

process.env.RATE_LIMIT_WINDOW = '1m'
process.env.RATE_LIMIT_MAX = '100000'
process.env.AUTH_RATE_LIMIT_WINDOW = '15m'
process.env.AUTH_RATE_LIMIT_MAX = '10000'
