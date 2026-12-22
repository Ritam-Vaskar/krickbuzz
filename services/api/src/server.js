import http from 'node:http'
import { createApp } from './app.js'
import { env } from './config/env.js'
import { logger } from './lib/logger.js'
import { connectDatabase, disconnectDatabase } from './lib/prisma.js'
import { connectRedis, disconnectRedis } from './lib/redis.js'
import { createShutdownManager } from './lib/shutdown.js'
import { startSessionCleanupScheduler } from './services/sessionCleanup.service.js'
import { simulatorService } from './services/simulator.service.js'
import { createHub, createRealtimeBridge, createWebSocketGateway } from './websocket/index.js'

async function main() {
  let httpServer = null
  let websocketGateway = null
  let realtimeBridge = null
  let sessionCleanup = null

  const shutdown = createShutdownManager({
    logger,
    timeoutMs: env.shutdownTimeoutMs,
    handlers: [
      {
        name: 'http server and websocket gateway',
        run: async () => {
          if (!httpServer) return

          let httpClosed = Promise.resolve()
          if (httpServer.listening) {
            httpClosed = new Promise((resolve, reject) => {
              httpServer.close((error) => (error ? reject(error) : resolve()))
            })
            httpServer.closeIdleConnections?.()
          }

          if (websocketGateway) await websocketGateway.close()
          await httpClosed
        },
      },
      {
        name: 'realtime bridge',
        run: async () => {
          if (realtimeBridge) await realtimeBridge.stop()
        },
      },
      {
        name: 'session cleanup scheduler',
        run: async () => {
          sessionCleanup?.stop()
        },
      },
      {
        name: 'match simulator',
        run: async () => {
          await simulatorService.stopAll()
        },
      },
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

  try {
    await connectDatabase()
    logger.info('database connected')
    await connectRedis()
    logger.info('redis connected')

    const app = createApp()
    httpServer = http.createServer(app)

    // The Redis subscriber is ready before the first socket can be accepted:
    // each connection joins its match room before querying PostgreSQL history.
    const hub = createHub({ log: logger })
    realtimeBridge = createRealtimeBridge({ hub, log: logger })
    await realtimeBridge.start()

    websocketGateway = createWebSocketGateway({
      httpServer,
      hub,
      realtimeReady: realtimeBridge.ready,
      log: logger,
    })

    await new Promise((resolve, reject) => {
      const onError = (error) => reject(error)
      httpServer.once('error', onError)
      httpServer.listen(env.port, env.host, () => {
        httpServer.off('error', onError)
        resolve()
      })
    })

    sessionCleanup = startSessionCleanupScheduler()

    logger.info('krikbuzz api listening', {
      host: env.host,
      port: env.port,
      wsPath: env.ws.path,
      nodeEnv: env.nodeEnv,
      corsOrigins: env.corsOrigins,
    })
  } catch (error) {
    logger.error('api server failed to start', { error })
    await shutdown.shutdown({ reason: 'startup failure', exitCode: 1 })
  }
}

main()
