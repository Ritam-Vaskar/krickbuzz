import {
  createNotificationDeliveryConsumer,
  createNotificationRouter,
} from './notificationConsumers.js'

export function createPushWorker(options = {}) {
  const router = createNotificationRouter(options)
  const delivery = createNotificationDeliveryConsumer(options)
  return {
    async start() {
      await router.start()
      await delivery.start()
    },
    async stop() {
      await Promise.all([router.stop(), delivery.stop()])
    },
  }
}
