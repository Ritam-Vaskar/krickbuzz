import { checkReadiness } from '../services/health.service.js'
import { realtimeRegistry } from '../websocket/metrics.js'

export function getHealth(req, res) {
  res.status(200).json({ status: 'ok' })
}

export function getRealtimeHealth(req, res) {
  res.status(200).json(realtimeRegistry.snapshot())
}

export async function getReadiness(req, res) {
  const report = await checkReadiness()
  res.status(report.ready ? 200 : 503).json(report)
}
