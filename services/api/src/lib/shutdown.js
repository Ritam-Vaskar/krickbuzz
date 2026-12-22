import { logger as defaultLogger } from './logger.js'

const TERMINATION_SIGNALS = ['SIGINT', 'SIGTERM']

export function createShutdownManager({
  logger = defaultLogger,
  timeoutMs = 10000,
  handlers = [],
  exit = (code) => process.exit(code),
} = {}) {
  let shuttingDown = false
  let complete = false

  async function shutdown({ reason = 'manual', exitCode = 0 } = {}) {
    if (shuttingDown) {
      logger.warn('shutdown already in progress', { reason })
      return
    }
    shuttingDown = true
    logger.info('shutdown started', { reason, exitCode })

    // Deliberately not unref'd: it keeps the loop alive long enough to force exit if a step hangs.
    const forceTimer = setTimeout(() => {
      logger.error('graceful shutdown timed out; forcing exit', { timeoutMs })
      exit(1)
    }, timeoutMs)

    let code = exitCode
    for (const handler of handlers) {
      const startedAt = Date.now()
      try {
        await handler.run()
        logger.info('shutdown step completed', { step: handler.name, durationMs: Date.now() - startedAt })
      } catch (error) {
        code = 1
        logger.error('shutdown step failed', { step: handler.name, error })
      }
    }

    clearTimeout(forceTimer)
    complete = true
    logger.info('shutdown complete', { exitCode: code })
    exit(code)
  }

  function registerSignals(target = process) {
    const onSignal = (signal) => {
      if (shuttingDown) {
        logger.warn('received second termination signal; exiting immediately', { signal })
        exit(1)
        return
      }
      void shutdown({ reason: signal, exitCode: 0 })
    }

    for (const signal of TERMINATION_SIGNALS) target.on(signal, onSignal)

    return () => {
      for (const signal of TERMINATION_SIGNALS) target.off(signal, onSignal)
    }
  }

  return {
    shutdown,
    registerSignals,
    get isShuttingDown() {
      return shuttingDown
    },
    get isComplete() {
      return complete
    },
  }
}
