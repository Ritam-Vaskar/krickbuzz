export function oversToBalls(overs = 0) {
  const value = Number(overs)
  if (!Number.isFinite(value)) return 0
  const completedOvers = Math.floor(value)
  const balls = Math.round((value - completedOvers) * 10)
  return completedOvers * 6 + balls
}

export function getCurrentInnings(match) {
  if (!match?.innings?.length) return null
  return match.innings[match.innings.length - 1]
}

export function getTeamById(match, teamId) {
  if (!match) return null
  return [match.homeTeam, match.awayTeam].find((team) => team.id === teamId) || null
}

export function getLiveEquation(match) {
  const live = match?.live
  if (!live) return null

  if (live.chase) {
    const { runsNeeded, ballsRemaining } = live.chase
    const ballLabel = ballsRemaining === 1 ? 'ball' : 'balls'
    return `Need ${runsNeeded} from ${ballsRemaining} ${ballLabel}`
  }

  if (typeof live.projection === 'number') {
    return `Projected ${live.projection}`
  }

  return null
}

export function getLiveRateLabel(match) {
  const live = match?.live
  if (!live) return null

  if (live.chase) {
    return `RRR ${Number(live.chase.requiredRate).toFixed(2)}`
  }

  return `CRR ${Number(live.currentRate).toFixed(2)}`
}

export function getStrikeRate(batter) {
  if (!batter?.balls) return '0.0'
  return ((batter.runs / batter.balls) * 100).toFixed(1)
}

export function getEconomy(bowler) {
  const balls = oversToBalls(bowler?.overs)
  if (!balls) return '0.00'
  return ((bowler.runs / balls) * 6).toFixed(2)
}

export function getMatchTitle(match) {
  if (!match) return ''
  return `${match.homeTeam.name} vs ${match.awayTeam.name}`
}

export function getResultBits(match) {
  if (!match?.result?.winnerTeamId) return { winner: null, loser: null }
  const allTeams = [match.homeTeam, match.awayTeam]
  return {
    winner: allTeams.find((team) => team.id === match.result.winnerTeamId) || null,
    loser: allTeams.find((team) => team.id !== match.result.winnerTeamId) || null,
  }
}
