import http from 'node:http'
import { createApp } from '../../src/app.js'
import { connectDatabase, disconnectDatabase, prisma } from '../../src/lib/prisma.js'
import { connectRedis, disconnectRedis, redis } from '../../src/lib/redis.js'
import { createBallHistoryLoader } from '../../src/websocket/ballEvents.js'
import { createHub } from '../../src/websocket/hub.js'
import { createRealtimeBridge } from '../../src/websocket/realtimeBridge.js'
import { createWebSocketGateway } from '../../src/websocket/gateway.js'
import { createRealtimeMetrics } from '../../src/websocket/metrics.js'
import { TestClient } from './client.js'

export { prisma, redis, TestClient }

export async function startTestServer(
  gatewayOptions = {},
  { manageDependencies = true, appOptions = {} } = {},
) {
  if (manageDependencies) {
    await connectDatabase()
    await connectRedis()
  }

  const app = createApp(appOptions)
  const server = http.createServer(app)
  const hub = createHub()
  const metrics = createRealtimeMetrics()
  const realtimeBridge = createRealtimeBridge({ hub })
  await realtimeBridge.start()

  const gateway = createWebSocketGateway({
    httpServer: server,
    hub,
    metrics,
    realtimeReady: realtimeBridge.ready,
    ...gatewayOptions,
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const { port } = server.address()
  const baseUrl = `http://127.0.0.1:${port}`
  let closed = false

  return {
    baseUrl,
    wsUrl: `ws://127.0.0.1:${port}/ws`,
    port,
    prisma,
    redis,
    hub,
    gateway,
    realtimeBridge,
    metrics,
    loadBallsSince: createBallHistoryLoader({ prisma }),
    createClient(options = {}) {
      return new TestClient(baseUrl, options)
    },
    async reset() {
      await prisma.authSession.deleteMany()
      await prisma.user.deleteMany()
      await redis.flushdb()
    },
    async close() {
      if (closed) return
      closed = true
      await gateway.close()
      await realtimeBridge.stop()
      await new Promise((resolve) => server.close(() => resolve()))
      if (manageDependencies) {
        await disconnectRedis()
        await disconnectDatabase()
      }
    },
  }
}
