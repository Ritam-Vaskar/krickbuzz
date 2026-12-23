const STATUS_MAP = Object.freeze({
  LIVE: 'live',
  SCHEDULED: 'upcoming',
  UPCOMING: 'upcoming',
  COMPLETED: 'completed',
  HISTORICAL: 'completed',
  REPLAY: 'completed',
})

export function normalizeTeam(team, tone = 'lime') {
  if (!team) return null
  return {
    ...team,
    shortName: team.shortName || team.code || team.name,
    tone,
  }
}

export function normalizeMatch(match) {
  if (!match || typeof match !== 'object') return match
  const toss =
    match.toss ??
    match.tossText ??
    (match.tossWinnerTeam?.name && match.tossDecision
      ? `${match.tossWinnerTeam.name} won the toss and chose ${String(match.tossDecision).toLowerCase()}.`
      : null)
  return {
    ...match,
    status: STATUS_MAP[match.status] ?? String(match.status || 'upcoming').toLowerCase(),
    homeTeam: normalizeTeam(match.homeTeam, 'lime'),
    awayTeam: normalizeTeam(match.awayTeam, 'ice'),
    toss,
    result: match.result ?? (match.resultSummary || match.winnerTeamId
      ? { winnerTeamId: match.winnerTeamId ?? null, text: match.resultSummary ?? null }
      : null),
    innings: Array.isArray(match.innings)
      ? match.innings.map((innings, index) => {
          const rawTeam = innings.team ?? innings.battingTeam
          const isAway = rawTeam?.id && match.awayTeam?.id && rawTeam.id === match.awayTeam.id
          const tone = isAway || index % 2 === 1 ? 'ice' : 'lime'
          return {
            ...innings,
            team: normalizeTeam(rawTeam, tone),
            runs: innings.runs ?? innings.total ?? 0,
            wickets: innings.wickets ?? 0,
            overs: innings.overs ?? 0,
          }
        })
      : [],
  }
}

export function normalizeStatus(status) {
  if (!status) return undefined
  const statuses = {
    live: 'LIVE',
    upcoming: 'SCHEDULED',
    scheduled: 'SCHEDULED',
    completed: 'COMPLETED',
    historical: 'HISTORICAL',
    replay: 'REPLAY',
  }
  return statuses[String(status).toLowerCase()] ?? status
}
