import { env } from '../config/env.js'
import { logger } from '../lib/logger.js'
import { connectDatabase, disconnectDatabase } from '../lib/prisma.js'
import { connectRedis, disconnectRedis } from '../lib/redis.js'
import { createShutdownManager } from '../lib/shutdown.js'
import { SIMULATOR_MATCH_ID } from '../simulator/constants.js'
import { simulatorService } from '../services/simulator.service.js'

async function main() {
  const shutdown = createShutdownManager({
    logger,
    timeoutMs: env.shutdownTimeoutMs,
    handlers: [
      { name: 'match simulator', run: () => simulatorService.stop(SIMULATOR_MATCH_ID) },
      { name: 'redis', run: () => disconnectRedis() },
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
  await connectRedis()

  const result = await simulatorService.start(SIMULATOR_MATCH_ID)
  logger.info('krikbuzz simulator worker ready', {
    matchId: SIMULATOR_MATCH_ID,
    started: result.started,
    alreadyRunning: result.alreadyRunning,
    intervalMs: result.intervalMs,
  })

  if (!result.started) {
    logger.info('simulator lock is held elsewhere; worker exiting', { matchId: SIMULATOR_MATCH_ID })
    await shutdown.shutdown({ reason: 'already-running', exitCode: 0 })
  }
}

main().catch(async (error) => {
  logger.error('simulator worker failed to start', { error })
  await disconnectRedis().catch(() => {})
  await disconnectDatabase().catch(() => {})
  process.exit(1)
})
