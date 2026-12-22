import { isDevelopmentMockEnabled } from '@/lib/config'
import { DATA_SOURCES } from '@/lib/constants'
import { ApiError } from './api-error'
import {
  mockAskMatch,
  mockGetMatchCentre,
  mockSendChatMessage,
  mockSubmitPrediction,
} from './dev/match-centre-mock'
import { apiRequest } from './http'
import { readEntity } from './normalize'

/**
 * Express API contract for the match centre
 * ----------------------------------------------------------------------------
 * GET /matches/:id/centre
 *   -> { data: MatchCentreSnapshot }
 *
 * MatchCentreSnapshot: {
 *   match,          // Match (same shape as lib/dev/mock-data.js)
 *   revision,       // monotonically increasing snapshot counter
 *   updatedAt,      // ISO timestamp of the snapshot
 *   commentary: [{ id, seq, over, ball, overs, label, runs, boundary, six,
 *                  wicket, wide, text, scoreAfter, batter, bowler, at,
 *                  overRuns?, overWickets? }],   // oldest -> newest
 *   momentum:   [{ over, runs, wickets, edge }], // edge: -100..100
 *   scorecard:  [{ inningsIndex, teamId, team, label, total, batting,
 *                  didNotBat, extras, bowling }],
 *   prediction: { id, question, status, options, totalVotes, resultOptionId, userVote },
 *   chat:       [{ id, author, initials, tone, text, at, mine }],
 *   leaderboard:[{ rank, id, name, handle, initials, team, points, matchPoints }]
 * }
 *
 * POST /matches/:id/chat          body { text }      -> { data: { message } }
 * POST /matches/:id/predictions   body { optionId }  -> { data: { prediction } }
 * POST /matches/:id/ask           body { question }  -> { data: { answer, followUps } }
 *
 * The frontend never derives scores, overs or rates — it renders the snapshot.
 * While NEXT_PUBLIC_API_URL is empty (development) the isolated mock backend
 * in services/dev/match-centre-mock.js answers these calls instead.
 */

const ENDPOINT = '/matches'
const MAX_CHAT_LENGTH = 240
const MAX_QUESTION_LENGTH = 300

function matchPath(matchId, suffix) {
  return `${ENDPOINT}/${encodeURIComponent(matchId)}${suffix}`
}

export async function getMatchCentre(matchId, { signal } = {}) {
  if (isDevelopmentMockEnabled()) {
    const snapshot = await mockGetMatchCentre(matchId)
    return { snapshot, source: DATA_SOURCES.mock }
  }

  const payload = await apiRequest(matchPath(matchId, '/centre'), { signal })
  return {
    snapshot: readEntity(payload, 'match centre', ['snapshot', 'centre']),
    source: DATA_SOURCES.api,
  }
}

export async function sendChatMessage(matchId, text) {
  const message = String(text || '').trim()

  if (!message) {
    throw new ApiError('Write a message before sending.', { status: 400, code: 'VALIDATION_ERROR' })
  }

  if (message.length > MAX_CHAT_LENGTH) {
    throw new ApiError(`Messages are limited to ${MAX_CHAT_LENGTH} characters.`, {
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  }

  if (isDevelopmentMockEnabled()) {
    return mockSendChatMessage(matchId, message)
  }

  const payload = await apiRequest(matchPath(matchId, '/chat'), {
    method: 'POST',
    body: { text: message },
  })

  return { message: readEntity(payload, 'chat message', ['message']) }
}

export async function submitPrediction(matchId, optionId) {
  if (!optionId) {
    throw new ApiError('Pick an option before locking it in.', { status: 400, code: 'VALIDATION_ERROR' })
  }

  if (isDevelopmentMockEnabled()) {
    return mockSubmitPrediction(matchId, optionId)
  }

  const payload = await apiRequest(matchPath(matchId, '/predictions'), {
    method: 'POST',
    body: { optionId },
  })

  return { prediction: readEntity(payload, 'prediction', ['prediction']) }
}

export async function askMatch(matchId, question) {
  const text = String(question || '').trim()

  if (!text) {
    throw new ApiError('Ask a question about the match first.', { status: 400, code: 'VALIDATION_ERROR' })
  }

  if (text.length > MAX_QUESTION_LENGTH) {
    throw new ApiError(`Questions are limited to ${MAX_QUESTION_LENGTH} characters.`, {
      status: 400,
      code: 'VALIDATION_ERROR',
    })
  }

  if (isDevelopmentMockEnabled()) {
    return mockAskMatch(matchId, text)
  }

  const payload = await apiRequest(matchPath(matchId, '/ask'), {
    method: 'POST',
    body: { question: text },
  })
  const result = readEntity(payload, 'answer', ['answer'])

  return {
    answer: result?.answer || '',
    followUps: Array.isArray(result?.followUps) ? result.followUps : [],
  }
}
