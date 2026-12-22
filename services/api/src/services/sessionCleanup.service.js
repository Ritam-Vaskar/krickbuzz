import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { authService } from './auth.service.js'

export function startSessionCleanupScheduler({
  intervalMs = env.session.cleanupIntervalMs,
  run = () => authService.cleanupExpiredSessions(),
  log = defaultLogger,
} = {}) {
  let running = false

  async function sweep() {
    if (running) return
    running = true
    try {
      const { deleted } = await run()
      if (deleted > 0) log.info('expired auth sessions cleaned up', { deleted })
    } catch (error) {
      log.warn('auth session cleanup failed', { error })
    } finally {
      running = false
    }
  }

  void sweep()
  const timer = setInterval(() => void sweep(), intervalMs)
  timer.unref?.()

  return {
    stop() {
      clearInterval(timer)
    },
    sweep,
  }
}
