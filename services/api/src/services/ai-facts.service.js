import { prisma } from '../lib/prisma.js'
import { calculateFromBalls, calculateRequiredRunRate, calculateRunRate, formatOvers } from './match.service.js'

function safeNumber(value, fallback = 0) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

export function routeAskQuestion(question) {
  const normalized = String(question).toLowerCase().replace(/[^\w\s+-]/g, ' ').replace(/\s+/g, ' ').trim()
  if (/\b(top|highest|leading)\b.*\b(scorer|runs)\b|\bwho.*top scorer\b/.test(normalized)) return 'TOP_SCORER'
  if (/\bcurrent batter\b|\bon strike\b|\bat the crease\b/.test(normalized)) return 'CURRENT_BATTER'
  if (/\bcurrent bowler\b|\bbowling now\b/.test(normalized)) return 'CURRENT_BOWLER'
  if (/\b(total|score|runs)\b.*\b(runs|score|total)\b|\bhow many runs\b|\binnings total\b/.test(normalized)) return 'TOTAL_RUNS'
  if (/\b(wickets|how many out)\b/.test(normalized)) return 'WICKETS'
  if (/\brun rate\b|\bruns per over\b/.test(normalized)) return 'RUN_RATE'
  if (/\b(boundaries|fours|sixes|4s|6s)\b/.test(normalized)) return 'BOUNDARIES'
  if (/\blast over\b|\bover just (bowled|completed)\b/.test(normalized)) return 'LAST_OVER'
  if (/\b(target|runs required|need|required run rate|chasing)\b/.test(normalized)) return 'TARGET'
  if (/\bbowling figures?\b|\bbowler.*(figures|stats|wickets)\b/.test(normalized)) return 'BOWLING_FIGURES'
  return 'UNSUPPORTED'
}

export async function retrieveAskFacts(matchId, route) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      innings: {
        orderBy: { inningsNumber: 'desc' },
        take: 1,
        include: { balls: { orderBy: { seq: 'asc' } } },
      },
    },
  })
  if (!match) return null
  const innings = match.innings[0] ?? null
  if (!innings) return { available: false, reason: 'innings data is unavailable' }

  const balls = [...innings.balls].sort((a, b) => a.seq - b.seq)
  const calculated = calculateFromBalls(balls)
  const runs = calculated.runs
  const wickets = calculated.wickets
  const legalBalls = calculated.legalBalls
  const oversPerInnings = safeNumber(match.oversPerInnings, 20)
  const topScorer = [...calculated.batting].sort((a, b) => b.runs - a.runs)[0] ?? null
  const lastBall = balls.at(-1) ?? null
  const lastOverNumber = lastBall?.overNumber ?? null
  const lastOverBalls = lastOverNumber === null ? [] : balls.filter((ball) => ball.overNumber === lastOverNumber)
  const lastOverRuns = lastOverBalls.reduce((sum, ball) => sum + safeNumber(ball.totalRuns), 0)
  const lastOverWickets = lastOverBalls.filter((ball) => ball.isWicket).length

  if (route === 'UNSUPPORTED') return { available: false, reason: 'unsupported question' }
  if (route === 'TOP_SCORER') {
    if (!topScorer) return { available: false, reason: 'top scorer is unavailable' }
    return { available: true, type: route, topScorer: topScorer.name, runs: topScorer.runs }
  }
  if (route === 'CURRENT_BATTER') {
    if (!lastBall) return { available: false, reason: 'current batter is unavailable' }
    const dismissed = lastBall.isWicket ? lastBall.wicket?.batterName : null
    if (lastBall.isWicket) return { available: true, type: route, currentBatter: lastBall.nonStrikerName ?? null, dismissedBatter: dismissed }
    return { available: true, type: route, currentBatter: lastBall.batterName, nonStriker: lastBall.nonStrikerName ?? null }
  }
  if (route === 'CURRENT_BOWLER') {
    if (!lastBall) return { available: false, reason: 'current bowler is unavailable' }
    return { available: true, type: route, currentBowler: lastBall.bowlerName }
  }
  if (route === 'TOTAL_RUNS') return { available: true, type: route, totalRuns: runs, wickets }
  if (route === 'WICKETS') return { available: true, type: route, wickets }
  if (route === 'RUN_RATE') return { available: true, type: route, runRate: calculateRunRate(runs, legalBalls), overs: formatOvers(legalBalls) }
  if (route === 'BOUNDARIES') {
    const fours = calculated.batting.reduce((sum, batter) => sum + batter.fours, 0)
    const sixes = calculated.batting.reduce((sum, batter) => sum + batter.sixes, 0)
    return { available: true, type: route, fours, sixes, boundaries: fours + sixes }
  }
  if (route === 'LAST_OVER') {
    if (lastOverNumber === null) return { available: false, reason: 'last over data is unavailable' }
    return { available: true, type: route, over: lastOverNumber + 1, runs: lastOverRuns, wickets: lastOverWickets }
  }
  if (route === 'TARGET') {
    if (innings.target === null) return { available: false, reason: 'target data is unavailable for this innings' }
    const runsRequired = Math.max(0, innings.target - runs)
    const requiredRunRate = calculateRequiredRunRate({ target: innings.target, runs, legalBalls, oversPerInnings })
    return { available: true, type: route, target: innings.target, runs: runsRequired, runsRequired, requiredRunRate }
  }
  if (route === 'BOWLING_FIGURES') {
    const bowler = [...calculated.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0] ?? null
    if (!bowler) return { available: false, reason: 'bowling figures are unavailable' }
    return { available: true, type: route, bowler: bowler.name, wickets: bowler.wickets, runs: bowler.runs, overs: bowler.overs, economy: bowler.economy }
  }
  return { available: false, reason: 'unsupported question' }
}

export function templateAskAnswer(facts) {
  if (!facts?.available) {
    return facts?.reason === 'unsupported question'
      ? 'I can only answer questions about the top scorer, current batter or bowler, total runs, wickets, run rate, boundaries, last over, target, runs required, and bowling figures.'
      : `I cannot answer that because ${facts?.reason ?? 'the requested match fact is unavailable'}.`
  }
  switch (facts.type) {
    case 'TOP_SCORER': return `The top scorer is ${facts.topScorer} with ${facts.runs} runs.`
    case 'CURRENT_BATTER': return facts.currentBatter ? `The current batter is ${facts.currentBatter}.` : 'The current batter is unavailable.'
    case 'CURRENT_BOWLER': return `The current bowler is ${facts.currentBowler}.`
    case 'TOTAL_RUNS': return `The innings total is ${facts.totalRuns} runs for ${facts.wickets} wickets.`
    case 'WICKETS': return `The innings has ${facts.wickets} wickets.`
    case 'RUN_RATE': return `The current run rate is ${facts.runRate} runs per over.`
    case 'BOUNDARIES': return `There have been ${facts.fours} fours and ${facts.sixes} sixes, ${facts.boundaries} boundaries in total.`
    case 'LAST_OVER': return `The last over is over ${facts.over}, with ${facts.runs} runs and ${facts.wickets} wickets.`
    case 'TARGET': return `The target is ${facts.target}; ${facts.runsRequired} runs are required${facts.requiredRunRate === null ? '.' : ` at ${facts.requiredRunRate} runs per over.`}`
    case 'BOWLING_FIGURES': return `${facts.bowler} has ${facts.wickets}/${facts.runs} from ${facts.overs} overs.`
    default: return 'I cannot answer that unsupported question.'
  }
}
