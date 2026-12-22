const CACHE_NAME = 'krikbuzz-public-match-snapshots-v1'
const MATCH_PREFIX = '/__krikbuzz_offline/matches/'
const MAX_SAVED_MATCHES = 20
const TEAM_FIELDS = ['id', 'name', 'shortName', 'code', 'tone', 'color', 'accent', 'colors']
const BALL_FIELDS = [
  'id',
  'seq',
  'inningsId',
  'over',
  'ball',
  'overs',
  'label',
  'runs',
  'boundary',
  'six',
  'wicket',
  'wide',
  'text',
  'scoreAfter',
  'batter',
  'bowler',
  'at',
  'aiGenerated',
]

function pick(value, fields) {
  if (!value || typeof value !== 'object') return null
  return Object.fromEntries(fields.filter((field) => value[field] !== undefined).map((field) => [field, value[field]]))
}

function cacheKey(matchId) {
  return `${location.origin}${MATCH_PREFIX}${encodeURIComponent(matchId)}`
}

function toPublicSnapshot(snapshot) {
  const match = snapshot?.match
  if (!match || typeof match.id !== 'string') return null

  const safeMatch = {
    ...pick(match, [
      'id',
      'status',
      'format',
      'stage',
      'league',
      'venue',
      'startAt',
      'oversPerInnings',
      'toss',
    ]),
    result: pick(match.result, ['text', 'winnerTeamId', 'margin', 'outcome']),
    homeTeam: pick(match.homeTeam, TEAM_FIELDS),
    awayTeam: pick(match.awayTeam, TEAM_FIELDS),
    innings: (match.innings || []).map((innings) => ({
      ...pick(innings, [
        'inningsId',
        'inningsIndex',
        'teamId',
        'label',
        'runs',
        'total',
        'wickets',
        'overs',
        'status',
        'target',
        'runsNeeded',
        'ballsRemaining',
        'runRate',
        'requiredRunRate',
        'extras',
      ]),
      team: pick(innings.team, TEAM_FIELDS),
      batting: (innings.batting || []).map((batter) =>
        pick(batter, ['name', 'runs', 'balls', 'fours', 'sixes', 'out', 'dismissal', 'onStrike']),
      ),
      didNotBat: (innings.didNotBat || []).map((batter) => pick(batter, ['name'])),
      bowling: (innings.bowling || []).map((bowler) =>
        pick(bowler, ['name', 'overs', 'maidens', 'runs', 'wickets', 'economy']),
      ),
      fallOfWickets: (innings.fallOfWickets || []).map((wicket) =>
        pick(wicket, ['batter', 'dismissal', 'score', 'over']),
      ),
    })),
  }

  if (match.live) {
    safeMatch.live = {
      ...pick(match.live, [
        'battingTeamId',
        'bowlingTeamId',
        'projection',
        'currentRate',
      ]),
      chase: pick(match.live.chase, ['target', 'runsNeeded', 'ballsRemaining', 'requiredRate']),
      batters: (match.live.batters || []).map((batter) =>
        pick(batter, ['name', 'runs', 'balls', 'fours', 'sixes', 'onStrike']),
      ),
      bowler: pick(match.live.bowler, ['name', 'overs', 'maidens', 'runs', 'wickets', 'economy']),
      lastWicket: pick(match.live.lastWicket, ['batter', 'dismissal', 'score', 'over']),
      recentBalls: (match.live.recentBalls || []).slice(-6).map((ball) => pick(ball, ['label', 'runs', 'boundary', 'six', 'wicket'])),
    }
  }

  return {
    match: safeMatch,
    revision: snapshot.revision ?? 0,
    updatedAt: snapshot.updatedAt ?? null,
    lastSeq: Number(snapshot.lastSeq) || 0,
    commentary: (snapshot.commentary || []).slice(-120).map((ball) => pick(ball, BALL_FIELDS)),
    momentum: (snapshot.momentum || []).map((innings) => ({
      ...pick(innings, ['inningsId', 'inningsNumber', 'label', 'isSimulated']),
      team: pick(innings.team, TEAM_FIELDS),
      overs: (innings.overs || []).slice(-30).map((over) =>
        pick(over, ['over', 'runs', 'wickets', 'deliveries']),
      ),
    })),
    scorecard: (snapshot.scorecard || []).map((innings) => ({
      ...pick(innings, [
        'inningsIndex',
        'inningsId',
        'teamId',
        'label',
        'runs',
        'total',
        'wickets',
        'overs',
        'status',
        'target',
        'runsNeeded',
        'ballsRemaining',
        'runRate',
        'requiredRunRate',
        'extras',
      ]),
      team: pick(innings.team, TEAM_FIELDS),
      batting: (innings.batting || []).map((batter) =>
        pick(batter, ['name', 'runs', 'balls', 'fours', 'sixes', 'out', 'dismissal', 'onStrike']),
      ),
      didNotBat: (innings.didNotBat || []).map((batter) => pick(batter, ['name'])),
      bowling: (innings.bowling || []).map((bowler) =>
        pick(bowler, ['name', 'overs', 'maidens', 'runs', 'wickets', 'economy']),
      ),
      fallOfWickets: (innings.fallOfWickets || []).map((wicket) =>
        pick(wicket, ['batter', 'dismissal', 'score', 'over']),
      ),
    })),
  }
}

export async function saveOfflineMatchSnapshot(matchId, snapshot) {
  if (typeof window === 'undefined' || !('caches' in window)) return false
  const safeSnapshot = toPublicSnapshot(snapshot)
  if (!safeSnapshot) return false

  const cache = await caches.open(CACHE_NAME)
  await cache.put(
    cacheKey(matchId),
    new Response(
      JSON.stringify({ savedAt: new Date().toISOString(), snapshot: safeSnapshot }),
      { headers: { 'Content-Type': 'application/json' } },
    ),
  )
  const records = await Promise.all(
    (await cache.keys()).map(async (request) => {
      const response = await cache.match(request)
      const record = response ? await response.json().catch(() => null) : null
      return { request, savedAt: new Date(record?.savedAt || 0).getTime() }
    }),
  )
  await Promise.all(records
    .sort((left, right) => right.savedAt - left.savedAt)
    .slice(MAX_SAVED_MATCHES)
    .map(({ request }) => cache.delete(request)))
  return true
}

export async function loadOfflineMatchSnapshot(matchId) {
  if (typeof window === 'undefined' || !('caches' in window)) return null
  const cache = await caches.open(CACHE_NAME)
  const response = await cache.match(cacheKey(matchId))
  if (!response) return null
  const record = await response.json()
  if (!record?.snapshot?.match) return null
  return record
}
