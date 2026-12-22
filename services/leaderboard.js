import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devLeaderboard } from '@/lib/dev/mock-data'
import { apiRequest } from './http'
import { readCollection } from './normalize'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * GET /matches/:id/leaderboard
 *   -> { data: Entry[] }   (or { entries: Entry[] })
 *
 * Entry: { id, rank, name, handle, initials, team, points, correctPicks,
 *          accuracy, streak, movement: { direction, places } }
 */

export async function getLeaderboard({ matchId, limit } = {}) {
  if (isDevelopmentMockEnabled()) {
    const items = limit ? devLeaderboard.slice(0, limit) : devLeaderboard
    return { items, source: DATA_SOURCES.mock }
  }

  if (!matchId) {
    return { items: [], source: DATA_SOURCES.api }
  }

  const query = Number.isInteger(limit) && limit > 0 ? `?limit=${limit}` : ''
  const payload = await apiRequest(`/matches/${encodeURIComponent(matchId)}/leaderboard${query}`)
  const items = readCollection(payload, 'leaderboard', ['entries', 'leaderboard', 'items'])
  const sorted = items
    .map((item) => {
      const name = item.name ?? 'Fan'
      const initials = name
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0] ?? '')
        .join('')
        .toUpperCase()
      return {
        ...item,
        id: item.id ?? item.userId,
        name,
        initials: item.initials ?? initials,
        points: Number(item.points) || 0,
      }
    })
    .sort((a, b) => a.rank - b.rank)

  return {
    items: limit ? sorted.slice(0, limit) : sorted,
    source: DATA_SOURCES.api,
  }
}
