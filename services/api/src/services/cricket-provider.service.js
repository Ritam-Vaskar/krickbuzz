import { env } from '../config/env.js'
import { logger as defaultLogger } from '../lib/logger.js'

const FORMAT_MAP = Object.freeze({
  t20: 'T20',
  t20i: 'T20',
  odi: 'ODI',
  test: 'TEST',
  t10: 'T10',
  hundred: 'THE_HUNDRED',
  the_hundred: 'THE_HUNDRED',
})

const OVERS_BY_FORMAT = Object.freeze({
  T20: 20,
  ODI: 50,
  TEST: 90,
  T10: 10,
  THE_HUNDRED: 17,
  CUSTOM: 20,
})

const EXTRA_TYPE_MAP = Object.freeze({
  wide: 'WIDE',
  wd: 'WIDE',
  'no-ball': 'NO_BALL',
  noball: 'NO_BALL',
  nb: 'NO_BALL',
  bye: 'BYE',
  b: 'BYE',
  'leg-bye': 'LEG_BYE',
  legbye: 'LEG_BYE',
  lb: 'LEG_BYE',
  penalty: 'PENALTY',
})

const DISMISSAL_MAP = Object.freeze({
  bowled: 'BOWLED',
  caught: 'CAUGHT',
  lbw: 'LBW',
  'run out': 'RUN_OUT',
  run_out: 'RUN_OUT',
  stumped: 'STUMPED',
  'hit wicket': 'HIT_WICKET',
  hit_wicket: 'HIT_WICKET',
  'caught and bowled': 'CAUGHT_AND_BOWLED',
  c_and_b: 'CAUGHT_AND_BOWLED',
  'retired hurt': 'RETIRED_HURT',
  'obstructing the field': 'OBSTRUCTING_THE_FIELD',
  'timed out': 'TIMED_OUT',
})

function normalizeTeamCode(name, fallbackCode) {
  if (typeof fallbackCode === 'string' && fallbackCode.trim().length > 0) {
    return fallbackCode.trim().toUpperCase().slice(0, 10)
  }
  const letters = String(name ?? 'TBD')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  return (letters || 'TBD').slice(0, 10)
}

function normalizeTeam(rawTeam, fallbackName) {
  if (typeof rawTeam === 'string') {
    const name = rawTeam.trim() || fallbackName
    return {
      name,
      shortName: name.slice(0, 40),
      code: normalizeTeamCode(name),
    }
  }
  const name = String(rawTeam?.name ?? fallbackName).trim() || fallbackName
  const shortName = String(rawTeam?.shortname ?? rawTeam?.shortName ?? name).trim().slice(0, 40)
  const code = normalizeTeamCode(name, rawTeam?.code ?? rawTeam?.shortname ?? rawTeam?.shortName)
  return { name, shortName, code }
}

function normalizeFormat(rawFormat) {
  const key = String(rawFormat ?? 't20').trim().toLowerCase()
  return FORMAT_MAP[key] ?? 'T20'
}

function normalizeStatus(rawStatus, matchEnded, matchStarted) {
  const text = String(rawStatus ?? '').trim().toUpperCase()
  if (matchEnded === true || text === 'COMPLETED' || text === 'FINISHED' || text === 'RESULT') {
    return 'COMPLETED'
  }
  if (matchStarted === true || text === 'LIVE' || text === 'IN_PROGRESS' || text === 'INNINGS BREAK') {
    return 'LIVE'
  }
  return 'SCHEDULED'
}

function normalizeExtraType(rawType) {
  if (!rawType) return null
  const key = String(rawType).trim().toLowerCase()
  return EXTRA_TYPE_MAP[key] ?? null
}

function normalizeDismissalType(rawType) {
  const key = String(rawType ?? 'other').trim().toLowerCase()
  return DISMISSAL_MAP[key] ?? 'OTHER'
}

function oversToLegalBalls(oversValue) {
  if (typeof oversValue !== 'number' || !Number.isFinite(oversValue) || oversValue < 0) return 0
  const whole = Math.floor(oversValue)
  const balls = Math.round((oversValue - whole) * 10)
  return whole * 6 + Math.min(5, Math.max(0, balls))
}

function normalizeCricApiScores(rawScores, homeTeam, awayTeam) {
  if (!Array.isArray(rawScores)) return []
  return rawScores
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry, idx) => {
      const label = String(entry.inning ?? `Innings ${idx + 1}`).trim()
      const lower = label.toLowerCase()
      const battingIsAway =
        lower.includes(awayTeam.name.toLowerCase()) && !lower.startsWith(homeTeam.name.toLowerCase())
      return {
        inningsNumber: idx + 1,
        label: label.slice(0, 60),
        runs: Number.isInteger(entry.r) ? entry.r : 0,
        wickets: Number.isInteger(entry.w) ? entry.w : 0,
        legalBalls: oversToLegalBalls(entry.o),
        battingSide: battingIsAway ? 'away' : 'home',
      }
    })
}

function normalizeCricApiMatch(raw) {
  if (!raw || !raw.id) return null
  const format = normalizeFormat(raw.matchType)
  const teams = Array.isArray(raw.teams) ? raw.teams : []
  const teamInfo = Array.isArray(raw.teamInfo) ? raw.teamInfo : []
  const homeTeam = normalizeTeam(teamInfo[0] ?? teams[0], 'Home Team')
  const awayTeam = normalizeTeam(teamInfo[1] ?? teams[1], 'Away Team')
  const startAt = raw.dateTimeGMT ? new Date(raw.dateTimeGMT) : new Date()
  const status = normalizeStatus(raw.status, raw.matchEnded, raw.matchStarted)

  return {
    externalId: String(raw.id),
    title: String(raw.name ?? `${homeTeam.name} vs ${awayTeam.name}`).slice(0, 160),
    league: raw.series_id ? String(raw.series_id).slice(0, 120) : 'International Cricket',
    format,
    oversPerInnings: OVERS_BY_FORMAT[format] ?? 20,
    status,
    resultSummary: status === 'COMPLETED' && raw.status ? String(raw.status).slice(0, 240) : null,
    venue: raw.venue ? String(raw.venue).slice(0, 160) : null,
    startAt: Number.isNaN(startAt.getTime()) ? new Date() : startAt,
    homeTeam,
    awayTeam,
    scores: normalizeCricApiScores(raw.score, homeTeam, awayTeam),
  }
}

function normalizeCustomMatch(raw) {
  if (!raw || !raw.externalId) return null
  const format = normalizeFormat(raw.format)
  const homeTeam = normalizeTeam(raw.homeTeam, 'Home Team')
  const awayTeam = normalizeTeam(raw.awayTeam, 'Away Team')
  const startAt = raw.startAt ? new Date(raw.startAt) : new Date()

  return {
    externalId: String(raw.externalId),
    title: String(raw.title ?? `${homeTeam.name} vs ${awayTeam.name}`).slice(0, 160),
    league: raw.league ? String(raw.league).slice(0, 120) : null,
    format,
    oversPerInnings: Number.isInteger(raw.oversPerInnings)
      ? raw.oversPerInnings
      : (OVERS_BY_FORMAT[format] ?? 20),
    status: normalizeStatus(raw.status),
    venue: raw.venue ? String(raw.venue).slice(0, 160) : null,
    startAt: Number.isNaN(startAt.getTime()) ? new Date() : startAt,
    homeTeam,
    awayTeam,
  }
}

function normalizeDelivery(raw, index) {
  if (!raw || typeof raw !== 'object') return null
  const batterName = String(raw.batterName ?? raw.batsman?.name ?? raw.batsman ?? '').trim()
  const bowlerName = String(raw.bowlerName ?? raw.bowler?.name ?? raw.bowler ?? '').trim()
  if (!batterName || !bowlerName) return null

  const extras = Number.isInteger(raw.extras) ? raw.extras : 0
  const extraType = extras > 0 ? (normalizeExtraType(raw.extraType) ?? 'BYE') : null
  const runsOffBat =
    extraType === 'WIDE'
      ? 0
      : Number.isInteger(raw.runsOffBat)
        ? raw.runsOffBat
        : Number.isInteger(raw.runs)
          ? Math.max(0, raw.runs - extras)
          : 0

  const isWicket = Boolean(raw.isWicket || raw.wicket)
  const wicket = isWicket
    ? {
        batterName: String(raw.wicket?.batterName ?? batterName).trim(),
        bowlerName: String(raw.wicket?.bowlerName ?? bowlerName).trim(),
        dismissalType: normalizeDismissalType(raw.wicket?.dismissalType ?? raw.wicketType),
        fielderName: raw.wicket?.fielderName ? String(raw.wicket.fielderName).trim() : null,
        description: raw.wicket?.description ? String(raw.wicket.description).trim() : null,
      }
    : undefined

  const externalBallId = String(
    raw.externalBallId ?? raw.id ?? `${raw.inningsNumber ?? raw.inning ?? 1}:${raw.over ?? 0}.${raw.ball ?? index + 1}`,
  )
  const deliveredAt = raw.deliveredAt ? new Date(raw.deliveredAt) : new Date()

  return {
    externalBallId,
    inningsNumber: Number.isInteger(raw.inningsNumber) ? raw.inningsNumber : 1,
    batterName,
    bowlerName,
    nonStrikerName: raw.nonStrikerName ? String(raw.nonStrikerName).trim() : null,
    runsOffBat,
    extras,
    extraType,
    isWicket,
    ...(wicket ? { wicket } : {}),
    deliveredAt: Number.isNaN(deliveredAt.getTime()) ? new Date().toISOString() : deliveredAt.toISOString(),
  }
}

/**
 * Creates a provider-agnostic client for fetching live cricket fixtures and
 * ball-by-ball deliveries from CricAPI or a custom REST feed.
 */
export function createCricketProviderClient({
  provider = env.cricketProvider.provider,
  baseUrl = env.cricketProvider.baseUrl,
  apiKey = env.cricketProvider.apiKey,
  timeoutMs = env.cricketProvider.timeoutMs,
  fetchFn = globalThis.fetch,
  log = defaultLogger,
} = {}) {
  function isConfigured() {
    if (provider === 'disabled') return false
    if (provider === 'cricapi') return Boolean(apiKey)
    return Boolean(baseUrl)
  }

  async function requestJson(path, query = {}) {
    if (!isConfigured()) {
      throw new Error('External cricket provider is not configured.')
    }
    if (typeof fetchFn !== 'function') {
      throw new Error('Fetch API is unavailable for external cricket provider.')
    }

    const url = new URL(`${baseUrl.replace(/\/+$/, '')}${path}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }
    if (provider === 'cricapi' && apiKey) {
      url.searchParams.set('apikey', apiKey)
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const headers = { Accept: 'application/json' }
      if (provider === 'custom' && apiKey) {
        headers.Authorization = `Bearer ${apiKey}`
      }
      const response = await fetchFn(url.toString(), {
        method: 'GET',
        headers,
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`Cricket provider HTTP ${response.status}`)
      }
      return await response.json()
    } finally {
      clearTimeout(timer)
    }
  }

  async function fetchMatches() {
    if (!isConfigured()) return []
    if (provider === 'cricapi') {
      const [currentPayload, upcomingPayload] = await Promise.all([
        requestJson('/currentMatches'),
        requestJson('/matches').catch(() => null),
      ])
      const rows = [
        ...(Array.isArray(currentPayload?.data) ? currentPayload.data : []),
        ...(Array.isArray(upcomingPayload?.data) ? upcomingPayload.data : []),
      ]
      const byId = new Map()
      for (const row of rows) {
        const match = normalizeCricApiMatch(row)
        if (match && !byId.has(match.externalId)) {
          byId.set(match.externalId, match)
        }
      }
      const normalized = [...byId.values()]
      log.debug?.('fetched external cricket matches', { provider, count: normalized.length })
      return normalized
    }

    const payload = await requestJson('/matches')
    const rows = Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.matches)
        ? payload.matches
        : []

    const normalized = []
    for (const row of rows) {
      const match = normalizeCustomMatch(row)
      if (match) normalized.push(match)
    }
    log.debug?.('fetched external cricket matches', { provider, count: normalized.length })
    return normalized
  }

  async function fetchMatchDeliveries(externalMatchId) {
    if (!isConfigured()) return []
    const path = provider === 'cricapi' ? '/match_bbb' : `/matches/${encodeURIComponent(externalMatchId)}/balls`
    const query = provider === 'cricapi' ? { id: externalMatchId } : {}
    const payload = await requestJson(path, query)
    const rows = Array.isArray(payload?.data?.bbb)
      ? payload.data.bbb
      : Array.isArray(payload?.balls)
        ? payload.balls
        : Array.isArray(payload?.data)
          ? payload.data
          : []

    const deliveries = []
    for (const [index, row] of rows.entries()) {
      const delivery = normalizeDelivery(row, index)
      if (delivery) deliveries.push(delivery)
    }
    return deliveries
  }

  return {
    provider,
    isConfigured,
    fetchMatches,
    fetchMatchDeliveries,
  }
}

export const cricketProviderClient = createCricketProviderClient()
