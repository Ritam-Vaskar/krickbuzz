import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'
import { connectDatabase, disconnectDatabase } from '../lib/prisma.js'
import { createShutdownManager } from '../lib/shutdown.js'
import { externalSyncService } from '../services/external-sync.service.js'

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function main() {
  let stopping = false
  let loopPromise = null

  const shutdown = createShutdownManager({
    logger,
    timeoutMs: env.shutdownTimeoutMs,
    handlers: [
      {
        name: 'external provider poller',
        run: async () => {
          stopping = true
          await loopPromise
        },
      },
      { name: 'database', run: () => disconnectDatabase() },
    ],
  })
  shutdown.registerSignals()

  process.on('uncaughtException', (error) => {
    logger.error('uncaught exception', { error })
    void shutdown.shutdown({ reason: 'uncaughtException', exitCode: 1 })
  })
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { error: reason })
    void shutdown.shutdown({ reason: 'unhandledRejection', exitCode: 1 })
  })

  await connectDatabase()

  if (env.cricketProvider.provider === 'disabled') {
    logger.info('external cricket provider is disabled (CRICKET_PROVIDER=disabled)')
  }

  let lastFixtureSyncAt = 0
  loopPromise = (async () => {
    while (!stopping) {
      const now = Date.now()
      try {
        if (now - lastFixtureSyncAt >= env.cricketProvider.fixtureSyncMs) {
          await externalSyncService.syncFixtures()
          lastFixtureSyncAt = Date.now()
        }
        await externalSyncService.pollLiveMatches()
      } catch (error) {
        logger.warn('external provider cycle failed', {
          errorName: error?.name ?? 'Error',
          message: error?.message,
        })
      }
      if (!stopping) await sleep(env.cricketProvider.pollMs)
    }
  })()

  logger.info('krikbuzz external cricket provider worker started', {
    provider: env.cricketProvider.provider,
    fixtureSyncMs: env.cricketProvider.fixtureSyncMs,
    pollMs: env.cricketProvider.pollMs,
  })
}

main().catch(async (error) => {
  logger.error('external provider worker failed to start', { error })
  await disconnectDatabase().catch(() => {})
  process.exit(1)
})
