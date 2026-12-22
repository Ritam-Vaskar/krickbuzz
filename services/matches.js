import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { devMatches } from '@/lib/dev/mock-data'
import { ApiError } from './api-error'
import { apiRequest } from './http'
import { readCollection, readEntity } from './normalize'
import { normalizeMatch, normalizeStatus } from './match-data'

/**
 * Express API contract
 * ----------------------------------------------------------------------------
 * GET /matches?status=live|upcoming|completed
 *   -> { data: Match[] }   (or { matches: Match[] })
 * GET /matches/:id
 *   -> { data: Match }     (or { match: Match })
 *
 * A Match has the same shape as the objects in lib/dev/mock-data.js, with team
 * records embedded so this frontend never needs to import sample team data.
 */

const ENDPOINT = '/matches'

function sortMatches(items, status) {
  const list = [...items]

  if (status === 'upcoming') {
    return list.sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())
  }

  if (status === 'completed') {
    return list.sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime())
  }

  return list
}

export async function getMatches({ status } = {}) {
  if (isDevelopmentMockEnabled()) {
    const items = status ? devMatches.filter((match) => match.status === status) : devMatches
    return { items: sortMatches(items, status), source: DATA_SOURCES.mock }
  }

  const queryStatus = normalizeStatus(status)
  const query = queryStatus ? `?status=${encodeURIComponent(queryStatus)}` : ''
  const payload = await apiRequest(`${ENDPOINT}${query}`)
  const items = readCollection(payload, 'matches', ['matches', 'items'])

  return { items: sortMatches(items.map(normalizeMatch), status), source: DATA_SOURCES.api }
}

export async function getHomeMatches() {
  const [live, upcoming, completed] = await Promise.all([
    getMatches({ status: 'live' }),
    getMatches({ status: 'upcoming' }),
    getMatches({ status: 'completed' }),
  ])

  const responses = [live, upcoming, completed]

  return {
    live: live.items.slice(0, 3),
    upcoming: upcoming.items.slice(0, 3),
    completed: completed.items.slice(0, 3),
    counts: {
      live: live.items.length,
      upcoming: upcoming.items.length,
      completed: completed.items.length,
    },
    source: responses.some((response) => response.source === DATA_SOURCES.mock)
      ? DATA_SOURCES.mock
      : DATA_SOURCES.api,
  }
}

export async function getMatchById(matchId) {
  if (isDevelopmentMockEnabled()) {
    const match = devMatches.find((item) => item.id === matchId)

    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'NOT_FOUND' })
    }

    return { match, source: DATA_SOURCES.mock }
  }

  const payload = await apiRequest(`${ENDPOINT}/${encodeURIComponent(matchId)}`)

  return {
    match: normalizeMatch(readEntity(payload, 'match', ['match'])),
    source: DATA_SOURCES.api,
  }
}
