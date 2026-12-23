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
import { buildMatchMomentum } from './match-momentum'
import { normalizeMatch, normalizeTeam } from './match-data'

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
 *   momentum:   [{ inningsId, label, isSimulated, overs: [{ over, runs, wickets, deliveries }] }],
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
 * The frontend renders score/rate snapshots and derives chart aggregates only
 * from the supplied ball-by-ball records.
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
    const mockBalls = (snapshot.commentary || [])
      .filter((entry) => !entry.isSynthetic)
      .map((entry) => ({
        inningsId: String(entry.inningsIndex ?? 0),
        overNumber: Number(entry.over) - 1,
        totalRuns: entry.runs,
        isWicket: entry.wicket,
      }))
    const mockInnings = (snapshot.scorecard || []).map((card, index) => ({
      ...card,
      inningsId: String(card.inningsIndex ?? index),
      inningsNumber: Number(card.inningsIndex) + 1 || index + 1,
    }))
    return {
      snapshot: {
        ...snapshot,
        momentum: buildMatchMomentum(mockBalls, mockInnings, true),
      },
      source: DATA_SOURCES.mock,
    }
  }

  const [matchPayload, scorecardPayload, ballsPayload, chatPayload, leaderboardPayload] = await Promise.all([
    apiRequest(matchPath(matchId, ''), { signal }),
    apiRequest(matchPath(matchId, '/scorecard'), { signal }),
    apiRequest(matchPath(matchId, '/balls?since=0'), { signal }),
    apiRequest(matchPath(matchId, '/chat?limit=50'), { signal }),
    apiRequest(matchPath(matchId, '/leaderboard'), { signal }).catch(() => ({ leaderboard: [] })),
  ])
  const rawMatch = readEntity(matchPayload, 'match', ['match'])
  const match = normalizeMatch(rawMatch)
  const scorecard = scorecardPayload?.scorecard ?? scorecardPayload?.data?.scorecard ?? []
  const rawBalls = ballsPayload?.balls ?? ballsPayload?.data?.balls ?? []
  const rawChat = chatPayload?.messages ?? chatPayload?.data?.messages ?? []
  const currentCard =
    [...scorecard].reverse().find((card) => card.status === 'IN_PROGRESS') ??
    scorecard[scorecard.length - 1] ??
    null
  const inningsBalls = currentCard
    ? rawBalls.filter((ball) => ball.inningsId === currentCard.inningsId).sort((a, b) => a.seq - b.seq)
    : []
  const recentBall = inningsBalls[inningsBalls.length - 1] ?? null
  const commentary = buildCommentaryFeed(rawBalls, scorecard)
  const innings = scorecard.map((card, index) => ({
    ...card,
    team: normalizeTeam(card.team ?? card.battingTeam, index % 2 === 0 ? 'lime' : 'ice'),
    runs: card.runs ?? card.total ?? 0,
    total: card.runs ?? card.total ?? 0,
    wickets: card.wickets ?? 0,
    overs: Number(card.overs) || 0,
  }))
  match.innings = innings

  const currentBatters = (currentCard?.batting ?? [])
    .filter((batter) => !batter.out)
    .slice(-2)
    .map((batter) => ({
      ...batter,
      onStrike: Boolean(recentBall && !recentBall.isWicket && batter.name === recentBall.batter),
    }))
  const currentBowler =
    currentCard?.bowling?.find((bowler) => bowler.name === recentBall?.bowler) ??
    currentCard?.bowling?.at(-1) ??
    null
  const runsNeeded = currentCard?.runsNeeded ?? null
  const ballsRemaining = currentCard?.ballsRemaining ?? null
  const target = currentCard?.target ?? null
  const live = match.status === 'live' && currentCard
    ? {
        battingTeamId: currentCard.teamId,
        bowlingTeamId: currentCard.bowlingTeam?.id ?? null,
        chase: target === null ? null : {
          target,
          runsNeeded: runsNeeded ?? Math.max(0, target - currentCard.runs),
          ballsRemaining: ballsRemaining ?? 0,
          requiredRate: currentCard.requiredRunRate ?? 0,
        },
        projection: target === null
          ? Math.round((Number(currentCard.runRate) || 0) * (Number(match.oversPerInnings) || 20))
          : null,
        currentRate: Number(currentCard.runRate) || 0,
        batters: currentBatters,
        bowler: currentBowler,
        lastWicket: currentCard.fallOfWickets?.at(-1)
          ? {
              batter: currentCard.fallOfWickets.at(-1).batter,
              dismissal: currentCard.fallOfWickets.at(-1).dismissal,
              score: currentCard.fallOfWickets.at(-1).score,
              over: currentCard.fallOfWickets.at(-1).over,
            }
          : null,
        recentBalls: inningsBalls.slice(-6).map(toRecentBall),
        winProbability: null,
      }
    : null
  match.live = live

  const rawLeaderboard = leaderboardPayload?.leaderboard ?? leaderboardPayload?.data?.leaderboard ?? []
  const prediction = buildOverPrediction(match, currentCard, inningsBalls)

  const snapshot = {
    match,
    revision: scorecardPayload?.revision ?? rawMatch.revision ?? 0,
    updatedAt: scorecardPayload?.updatedAt ?? rawMatch.updatedAt ?? new Date().toISOString(),
    lastSeq: rawBalls.reduce((max, ball) => Math.max(max, Number(ball.seq) || 0), 0),
    commentary,
    momentum: buildMatchMomentum(rawBalls, innings, match.source === 'SIMULATOR'),
    scorecard: innings.map((card, inningsIndex) => ({ ...card, inningsIndex })),
    prediction,
    chat: rawChat.map(toChatMessage),
    leaderboard: rawLeaderboard.map(toLeaderboardEntry),
  }

  return {
    snapshot,
    source: DATA_SOURCES.api,
  }
}

function toRecentBall(ball) {
  const label = ball.isWicket
    ? 'W'
    : ball.extraType === 'WIDE'
      ? `${ball.totalRuns}Wd`
      : ball.extraType === 'NO_BALL'
        ? `${ball.totalRuns}Nb`
        : String(ball.totalRuns)
  return {
    label,
    runs: ball.totalRuns,
    boundary: ball.runsOffBat === 4,
    six: ball.runsOffBat === 6,
    wicket: Boolean(ball.isWicket),
  }
}

function buildCommentaryFeed(balls, scorecard) {
  const scores = new Map()
  for (const card of scorecard) scores.set(card.inningsId, { runs: 0, wickets: 0 })

  return [...balls]
    .sort((a, b) => a.seq - b.seq)
    .map((ball) => {
      const score = scores.get(ball.inningsId) ?? { runs: 0, wickets: 0 }
      score.runs += Number(ball.totalRuns) || 0
      if (ball.isWicket) score.wickets += 1
      scores.set(ball.inningsId, score)

      const batter = ball.batter ?? ball.batterName ?? 'the batter'
      const bowler = ball.bowler ?? ball.bowlerName ?? 'the bowler'
      const wicketDescription = ball.wicketDetails?.description
      let text
      if (ball.commentary?.aiStatus === 'COMPLETED') {
        text = ball.commentary.text
      } else if (wicketDescription) {
        text = `${ball.wicketDetails.batterName ?? batter} out: ${wicketDescription}.`
      } else if (ball.extraType) {
        text = `${ball.extraType.replace('_', ' ').toLowerCase()}; ${ball.totalRuns} run${ball.totalRuns === 1 ? '' : 's'} recorded.`
      } else if (ball.runsOffBat === 4) {
        text = `Four by ${batter}.`
      } else if (ball.runsOffBat === 6) {
        text = `Six by ${batter}.`
      } else if (ball.runsOffBat === 0) {
        text = `No run to ${batter}.`
      } else {
        text = `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} by ${batter}.`
      }

      return {
        id: ball.id,
        seq: ball.seq,
        inningsId: ball.inningsId,
        over: ball.overNumber + 1,
        ball: ball.ballNumber,
        overs: `${ball.overNumber}.${ball.ballNumber}`,
        label: toRecentBall(ball).label,
        runs: ball.totalRuns,
        boundary: ball.runsOffBat === 4,
        six: ball.runsOffBat === 6,
        wicket: Boolean(ball.isWicket),
        wide: ball.extraType === 'WIDE',
        text,
        aiGenerated: ball.commentary?.source === 'AI' && ball.commentary?.aiStatus === 'COMPLETED',
        scoreAfter: `${score.runs}/${score.wickets}`,
        batter,
        bowler,
        at: ball.deliveredAt ?? ball.createdAt,
      }
    })
}

function toLeaderboardEntry(entry, index) {
  const name = entry.name ?? 'Fan'
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? '')
    .join('')
    .toUpperCase()
  return {
    id: entry.userId ?? entry.id ?? `${name}-${index}`,
    rank: entry.rank ?? index + 1,
    name,
    initials: entry.initials ?? (initials || 'FN'),
    points: Number(entry.points) || 0,
    matchPoints: Number(entry.points) || 0,
  }
}

function buildOverPrediction(match, currentCard, inningsBalls) {
  if (match.status !== 'live' || !currentCard || currentCard.status === 'COMPLETED') {
    return null
  }
  const inningsNumber = Number(currentCard.inningsNumber) || 1
  const legalBalls = Math.max(0, Number(currentCard.legalBalls) || 0)
  const currentOver = Math.floor(legalBalls / 6)
  const currentOverStarted =
    legalBalls % 6 > 0 || inningsBalls.some((ball) => Number(ball.overNumber) === currentOver)
  const targetOver = currentOverStarted ? currentOver + 1 : currentOver
  const maxOvers = Number(match.oversPerInnings) || 20
  const isOpen = targetOver < maxOvers

  return {
    id: `${match.id}:${inningsNumber}:${targetOver}`,
    mode: 'over_runs',
    innings: inningsNumber,
    over: targetOver,
    question: isOpen
      ? `Predict runs in Over ${targetOver + 1} (Innings ${inningsNumber})`
      : `All ${maxOvers} overs started for Innings ${inningsNumber}`,
    scoringRule: 'Exact bucket +10 pts · Adjacent bucket +3 pts · Locks when the over begins',
    status: isOpen ? 'open' : 'locked',
    options: [
      { id: '0-5', label: '0–5 runs', hint: 'Tight over · +10 exact / +3 adjacent' },
      { id: '6-10', label: '6–10 runs', hint: 'Steady scoring · +10 exact / +3 adjacent' },
      { id: '11+', label: '11+ runs', hint: 'Big over · +10 exact / +3 adjacent' },
    ],
    totalVotes: 0,
    userVote: null,
    resultOptionId: null,
  }
}

function toChatMessage(message) {
  const author = message.author ?? message.user?.name ?? 'Fan'
  const initials = author.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()
  return {
    ...message,
    author,
    initials: message.initials ?? initials,
    tone: message.tone ?? 'ice',
    at: message.at ?? message.createdAt,
    text: message.text ?? message.body ?? '',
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

export async function submitPrediction(matchId, optionId, context = {}) {
  if (!optionId) {
    throw new ApiError('Pick an option before locking it in.', { status: 400, code: 'VALIDATION_ERROR' })
  }

  if (isDevelopmentMockEnabled()) {
    return mockSubmitPrediction(matchId, optionId)
  }

  const innings = Number.isInteger(context.innings) ? context.innings : 1
  const over = Number.isInteger(context.over) ? context.over : 0
  const payload = await apiRequest(matchPath(matchId, '/predictions'), {
    method: 'POST',
    body: { innings, over, bucket: optionId },
  })

  const created = readEntity(payload, 'prediction', ['prediction'])
  return {
    prediction: {
      ...created,
      userVote: created?.bucket ?? optionId,
      status: 'locked',
    },
  }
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
