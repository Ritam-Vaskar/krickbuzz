export const BALLS_PER_OVER = 6
export const WICKETS_PER_INNINGS = 10
export const NON_LEGAL_EXTRA_TYPES = Object.freeze(new Set(['WIDE', 'NO_BALL']))

export function isLegalDelivery(extraType) {
  return !NON_LEGAL_EXTRA_TYPES.has(extraType ?? null)
}

export function legalBallIncrement(extraType) {
  return isLegalDelivery(extraType) ? 1 : 0
}

export function formatOvers(legalBalls) {
  const balls = Math.max(0, Number.isFinite(Number(legalBalls)) ? Math.trunc(Number(legalBalls)) : 0)
  return `${Math.floor(balls / BALLS_PER_OVER)}.${balls % BALLS_PER_OVER}`
}

export function isInningsComplete({
  runs = 0,
  wickets = 0,
  legalBalls = 0,
  target = null,
  oversPerInnings = 20,
}) {
  if (wickets >= WICKETS_PER_INNINGS) return true
  if (legalBalls >= oversPerInnings * BALLS_PER_OVER) return true
  if (target !== null && target !== undefined && runs >= target) return true
  return false
}

export function resolveMatchResult({
  firstInningsRuns,
  secondInningsRuns,
  secondInningsWickets,
  secondBattingTeamId,
  secondBowlingTeamId,
}) {
  const target = firstInningsRuns + 1

  if (secondInningsRuns >= target) {
    const wicketsRemaining = Math.max(0, WICKETS_PER_INNINGS - secondInningsWickets)
    return {
      winnerTeamId: secondBattingTeamId,
      marginType: 'wickets',
      margin: wicketsRemaining,
    }
  }

  if (secondInningsRuns === firstInningsRuns) {
    return { winnerTeamId: null, marginType: 'tie', margin: 0 }
  }

  return {
    winnerTeamId: secondBowlingTeamId,
    marginType: 'runs',
    margin: firstInningsRuns - secondInningsRuns,
  }
}

export function buildResultSummary({ result, winnerTeamName, marginType, margin }) {
  if (marginType === 'tie') return 'Match tied'
  if (marginType === 'wickets') {
    return `${winnerTeamName ?? 'Chasing side'} won by ${margin} wicket${margin === 1 ? '' : 's'}`
  }
  return `${winnerTeamName ?? 'Defending side'} won by ${margin} run${margin === 1 ? '' : 's'}`
}
