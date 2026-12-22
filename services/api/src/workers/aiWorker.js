import { createAiConsumer } from './aiConsumer.js'

export function createAiWorker(options = {}) {
  const consumer = createAiConsumer(options)
  return {
    start: () => consumer.start(),
    stop: () => consumer.stop(),
  }
}
