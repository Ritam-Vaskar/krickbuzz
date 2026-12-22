const LATENCY_SAMPLE_LIMIT = 512

const COUNTER_KEYS = [
  'connectionsTotal',
  'connectionsClosed',
  'connectionsRejected',
  'authFailures',
  'messagesSent',
  'bytesSent',
  'ballsReplayed',
  'ballsLive',
  'ballsBuffered',
  'duplicatesDropped',
  'outOfOrderBuffered',
  'backpressureDrops',
  'slowClientsClosed',
  'malformedMessages',
  'binaryMessages',
  'replayErrors',
  'bufferedOverflows',
  'replaysCompleted',
  'actionsAuthorized',
  'actionsRejected',
]

function round(value) {
  return Math.round(value * 100) / 100
}

function percentile(sorted, ratio) {
  if (sorted.length === 0) return 0
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))
  return round(sorted[index])
}

export function createRealtimeMetrics() {
  const counters = Object.fromEntries(COUNTER_KEYS.map((key) => [key, 0]))
  const latencySamples = []
  const latency = { count: 0, sum: 0, max: 0, last: 0 }
  const replay = { count: 0, sum: 0, max: 0, last: 0 }

  function inc(name, amount = 1) {
    if (!(name in counters)) {
      counters[name] = 0
    }
    counters[name] += amount
    return counters[name]
  }

  function observeDeliveryLatency(latencyMs) {
    if (!Number.isFinite(latencyMs) || latencyMs < 0) return
    latency.count += 1
    latency.sum += latencyMs
    latency.last = round(latencyMs)
    if (latencyMs > latency.max) latency.max = round(latencyMs)
    latencySamples.push(latencyMs)
    if (latencySamples.length > LATENCY_SAMPLE_LIMIT) latencySamples.shift()
  }

  function recordReplayDuration(durationMs) {
    if (!Number.isFinite(durationMs) || durationMs < 0) return
    replay.count += 1
    replay.sum += durationMs
    replay.last = round(durationMs)
    if (durationMs > replay.max) replay.max = round(durationMs)
  }

  function snapshot(extra = {}) {
    const sorted = [...latencySamples].sort((left, right) => left - right)
    return {
      ...counters,
      ...extra,
      deliveryLatencyMs: {
        samples: latency.count,
        last: latency.last,
        avg: latency.count > 0 ? round(latency.sum / latency.count) : 0,
        p50: percentile(sorted, 0.5),
        p95: percentile(sorted, 0.95),
        p99: percentile(sorted, 0.99),
        max: latency.max,
      },
      replayDurationMs: {
        samples: replay.count,
        last: replay.last,
        avg: replay.count > 0 ? round(replay.sum / replay.count) : 0,
        max: replay.max,
      },
    }
  }

  return { inc, observeDeliveryLatency, recordReplayDuration, snapshot, counters }
}

// Process-wide registry so the health endpoint can report every gateway
// running in this API instance without importing the server bootstrap.
const gateways = new Set()

export const realtimeRegistry = {
  register(gateway) {
    gateways.add(gateway)
    return () => gateways.delete(gateway)
  },
  unregister(gateway) {
    gateways.delete(gateway)
  },
  snapshot() {
    const instances = [...gateways].map((gateway) => gateway.stats())
    const aggregate = {
      instances: instances.length,
      activeConnections: 0,
      connectionsLive: 0,
      connectionsCatchingUp: 0,
      authenticatedConnections: 0,
      rooms: 0,
      bufferedEvents: 0,
      totalConnections: 0,
      totalBallsReplayed: 0,
      totalBallsLive: 0,
      totalBackpressureDrops: 0,
      maxDeliveryLatencyMs: 0,
      maxReplayDurationMs: 0,
      gatewayStats: instances,
    }
    for (const stats of instances) {
      aggregate.activeConnections += stats.activeConnections ?? 0
      aggregate.connectionsLive += stats.connectionsLive ?? 0
      aggregate.connectionsCatchingUp += stats.connectionsCatchingUp ?? 0
      aggregate.authenticatedConnections += stats.authenticatedConnections ?? 0
      aggregate.rooms += stats.rooms ?? 0
      aggregate.bufferedEvents += stats.bufferedEvents ?? 0
      aggregate.totalConnections += stats.connectionsTotal ?? 0
      aggregate.totalBallsReplayed += stats.ballsReplayed ?? 0
      aggregate.totalBallsLive += stats.ballsLive ?? 0
      aggregate.totalBackpressureDrops += stats.backpressureDrops ?? 0
      aggregate.maxDeliveryLatencyMs = Math.max(
        aggregate.maxDeliveryLatencyMs,
        stats.deliveryLatencyMs?.max ?? 0,
      )
      aggregate.maxReplayDurationMs = Math.max(
        aggregate.maxReplayDurationMs,
        stats.replayDurationMs?.max ?? 0,
      )
    }
    return aggregate
  },
}
