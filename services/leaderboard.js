import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devLeaderboard } from '@/lib/dev/mock-data'
import { apiRequest } from './http'
import { readCollection } from './normalize'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * GET /leaderboard?limit=10
 *   -> { data: Entry[] }   (or { entries: Entry[] })
 *
 * Entry: { id, rank, name, handle, initials, team, points, correctPicks,
 *          accuracy, streak, movement: { direction, places } }
 */

const ENDPOINT = '/leaderboard'

export async function getLeaderboard({ limit } = {}) {
  if (isDevelopmentMockEnabled()) {
    const items = limit ? devLeaderboard.slice(0, limit) : devLeaderboard
    return { items, source: DATA_SOURCES.mock }
  }

  const query = Number.isInteger(limit) && limit > 0 ? `?limit=${limit}` : ''
  const payload = await apiRequest(`${ENDPOINT}${query}`)
  const items = readCollection(payload, 'leaderboard', ['entries', 'leaderboard', 'items'])
  const sorted = [...items].sort((a, b) => a.rank - b.rank)

  return {
    items: limit ? sorted.slice(0, limit) : sorted,
    source: DATA_SOURCES.api,
  }
}
