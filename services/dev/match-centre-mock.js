/**
 * DEVELOPMENT MOCK BACKEND — NOT LIVE DATA
 * ----------------------------------------------------------------------------
 * This module stands in for the Express score service while the API is not
 * connected. Everything here is "backend" logic: it owns the authoritative
 * score state, advances the scripted live matches, and returns snapshots that
 * the frontend renders as-is. Components never import this file directly —
 * they go through services/match-centre.js.
 *
 * Scripted live matches advance one delivery every BALL_INTERVAL_MS in the
 * browser so the preview shows a moving feed. On the server (SSR) the base
 * snapshot is returned unchanged.
 */

import { getTeamById, oversToBalls } from '@/lib/cricket'
import { devLeaderboard, devMatches } from '@/lib/dev/mock-data'
import { formatLongDate, formatMatchTime, formatOvers } from '@/lib/format'
import { ApiError } from '../api-error'

const OVERS_PER_INNINGS = 20
const TOTAL_BALLS = OVERS_PER_INNINGS * 6
const BALL_INTERVAL_MS = 5000
const MAX_CHAT_LENGTH = 240

const ROSTERS = {
  meteors: [
    'Aryan Mehta',
    'Kabir Sen',
    'Ishaan Verma',
    'Rudra Nair',
    'Vivaan Shah',
    'Arjun Pillai',
    'Neel Kapadia',
    'Dhruv Menon',
    'Sahil Khan',
    'Rohan Bhatt',
    'Yash Deshmukh',
  ],
  dynamos: [
    'Luke Ferreira',
    'Marcus Dsouza',
    'Aditya Rane',
    'Kunal Chopra',
    'Varun Sethi',
    'Nikhil Arora',
    'Rehan Qureshi',
    'Tanmay Joshi',
    'Pranav Gill',
    'Sameer Kohli',
    'Josh Pereira',
  ],
  blaze: [
    'Marco Klein',
    'Siddharth Rao',
    'Harsh Vardhan',
    'Naveen Reddy',
    'Anup Sagar',
    'Kiran Shetty',
    'Vikrant Bose',
    'Manav Gupta',
    'Lakshya Jain',
    'Dinesh Kumar',
    'Owen Blake',
  ],
  chargers: [
    'Rohan Iyer',
    'Dev Malhotra',
    'Aarav Singh',
    'Karthik Subramanian',
    'Vignesh Raman',
    'Anirudh Balaji',
    'Surya Prakash',
    'Harish Kumar',
    'Ashwin Raj',
    'Rahul Menon',
    'Sanjay Iyer',
  ],
  kites: [
    'Neel Sharma',
    'Ritwik Das',
    'Samar Roy',
    'Abhishek Ghosh',
    'Sourav Dutta',
    'Debojit Sen',
    'Arko Chatterjee',
    'Bikram Basu',
    'Sayan Mukherjee',
    'Rishav Paul',
    'Amit Dey',
  ],
  panthers: [
    'Gurpreet Sandhu',
    'Harjot Bedi',
    'Tejas Ahluwalia',
    'Manpreet Gill',
    'Raghav Khanna',
    'Jaskaran Mann',
    'Aryan Sethi',
    'Vikram Bajwa',
    'Karan Dhillon',
    'Sahil Wadhwa',
    'Armaan Grewal',
  ],
  raptors: [
    'Imran Qureshi',
    'Prithvi Rathore',
    'Devansh Chauhan',
    'Yuvraj Shekhawat',
    'Mahipal Rana',
    'Kartik Solanki',
    'Abhimanyu Tomar',
    'Nitin Bishnoi',
    'Rajat Pawar',
    'Shubham Meena',
    'Aakash Yadav',
  ],
  hawks: [
    'Farhan Baig',
    'Rohit Naik',
    'Sai Teja',
    'Nithin Reddy',
    'Ayaan Siddiqui',
    'Imtiaz Ahmed',
    'Vamsi Krishna',
    'Pradeep Rao',
    'Arif Khan',
    'Mahesh Babu',
    'Nabeel Qamar',
  ],
}

function ball(runs, extra = {}) {
  return { runs, boundary: runs >= 4, six: runs === 6, ...extra }
}

const LIVE_SCRIPTS = {
  'pnl-045': [ball(1), ball(4), ball(0), ball(2), ball(6), { wide: true }, ball(1), { wicket: true }, ball(2), ball(1)],
  'pnl-046': [ball(1), ball(4), ball(0), ball(1), ball(6), ball(1), { wicket: true }, ball(2), ball(1), ball(0)],
  'pnl-047': [ball(1), ball(4), ball(1), ball(0), ball(1), ball(6), ball(1), ball(2), { wide: true }, ball(0)],
}

const FOUR_LINES = [
  'Driven through the covers.',
  'Flicked fine past short fine leg.',
  'Cut hard behind point.',
  'Whipped off the pads through mid-wicket.',
]

const SIX_LINES = [
  'Launched over long-on!',
  'Slog-swept into the stands!',
  'Picked the length early and cleared cow corner!',
]

const DOT_LINES = ['defended back to the bowler', 'beaten outside off', 'pushed to cover', 'left alone outside off']
const ONE_LINES = ['worked to mid-wicket', 'nudged to square leg', 'pushed to long-on', 'tucked off the pads']
const TWO_LINES = ['placed into the deep on the off side', 'driven to deep cover', 'flicked into the gap at mid-wicket']
const PAST_OUTCOMES = [0, 0, 1, 1, 1, 2, 3, 4, 0, 1, 6, 2]

function hashString(value) {
  let hash = 2166136261
  const text = String(value)
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function createRng(seed) {
  let state = seed | 0
  return function next() {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1))
}

function shuffle(list, rng) {
  const items = [...list]
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function clone(value) {
  return typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value))
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function splitInt(total, weights) {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0))
  const count = weights.length
  if (!count) return []
  const safeWeights = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0.0001))
  const sum = safeWeights.reduce((acc, value) => acc + value, 0)
  const raw = safeWeights.map((weight) => (safeTotal * weight) / sum)
  const floors = raw.map((value) => Math.floor(value))
  let remainder = safeTotal - floors.reduce((acc, value) => acc + value, 0)
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index)
  for (let k = 0; k < remainder; k++) {
    floors[order[k % order.length].index] += 1
  }
  return floors
}

function splitCapped(total, count, cap, rng) {
  const out = Array(count).fill(0)
  let remaining = Math.max(0, Math.round(Number(total) || 0))
  let guard = 0
  while (remaining > 0 && guard < 100000) {
    const index = Math.floor(rng() * count)
    if (out[index] < cap) {
      out[index] += 1
      remaining -= 1
    }
    guard += 1
  }
  if (remaining > 0) {
    for (let i = 0; i < count && remaining > 0; i++) {
      const add = Math.min(cap - out[i], remaining)
      out[i] += add
      remaining -= add
    }
  }
  return out
}

function splitExtras(total, rng) {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0))
  const wides = safeTotal > 0 ? Math.min(safeTotal, Math.max(1, Math.round(safeTotal * (0.35 + rng() * 0.2)))) : 0
  const rest = safeTotal - wides
  const legByes = rest > 0 ? Math.min(rest, Math.max(0, Math.round(rest * (0.3 + rng() * 0.3)))) : 0
  const byes = rest - legByes
  return { total: safeTotal, byes, legByes, wides, noBalls: 0 }
}

function ballsToOversNumber(balls) {
  const value = Math.max(0, Math.round(Number(balls) || 0))
  return Number(`${Math.floor(value / 6)}.${value % 6}`)
}

function ballNotation(deliveryNumber) {
  return `${Math.floor((deliveryNumber - 1) / 6)}.${((deliveryNumber - 1) % 6) + 1}`
}

function lastName(name) {
  const parts = String(name || '').trim().split(/\s+/)
  return parts[parts.length - 1] || String(name || '')
}

function statSixes(runs) {
  return runs >= 20 ? Math.max(1, Math.floor(runs / 24)) : 0
}

function statFours(runs) {
  const spendable = runs - statSixes(runs) * 6
  return spendable >= 4 ? Math.max(1, Math.floor(spendable / 6)) : 0
}

function stripTrailingFigures(value) {
  return String(value || '').replace(/\s*\d+\s*\(\d+\)\s*$/, '').trim() || 'out'
}

function parseLastWicket(lastWicket) {
  if (!lastWicket) return null
  const match = /(\d+)\s*\((\d+)\)/.exec(lastWicket.dismissal || '')
  return {
    name: lastWicket.batter,
    runs: match ? Number(match[1]) : 0,
    balls: match ? Number(match[2]) : 0,
    dismissal: stripTrailingFigures(lastWicket.dismissal),
  }
}

function pickDismissal(rng, bowlerName, fielders) {
  const fielder = fielders.length ? fielders[Math.floor(rng() * fielders.length)] : 'fielder'
  const roll = rng()
  if (roll < 0.34) return `b ${lastName(bowlerName)}`
  if (roll < 0.6) return `c ${lastName(fielder)} b ${lastName(bowlerName)}`
  if (roll < 0.78) return `lbw b ${lastName(bowlerName)}`
  if (roll < 0.9) return `c & b ${lastName(bowlerName)}`
  return `c ${lastName(fielder)} b ${lastName(bowlerName)}`
}

function describeBall({ bowlerName, batterName, runs, wicket, wide, dismissalText, variant = 0 }) {
  const from = `${lastName(bowlerName)} to ${lastName(batterName)}`
  const index = Math.abs(variant)
  if (wide) {
    return `${from}, wide — ${index % 2 === 0 ? 'sprayed down the leg side' : 'floated well outside off'}.`
  }
  if (wicket) return `${from}, OUT! ${dismissalText || 'gone'}.`
  if (runs === 6) return `${from}, SIX! ${SIX_LINES[index % SIX_LINES.length]}`
  if (runs === 4) return `${from}, FOUR! ${FOUR_LINES[index % FOUR_LINES.length]}`
  if (runs === 0) return `${from}, no run, ${DOT_LINES[index % DOT_LINES.length]}.`
  if (runs === 1) return `${from}, 1 run, ${ONE_LINES[index % ONE_LINES.length]}.`
  if (runs === 2) return `${from}, 2 runs, ${TWO_LINES[index % TWO_LINES.length]}.`
  return `${from}, ${runs} runs, placed into the gap and they run hard.`
}

function computeEdge(entry) {
  return Math.max(-100, Math.min(100, Math.round((entry.runs - 8) * 7) - entry.wickets * 24))
}

function rateFrom(runs, balls) {
  return balls > 0 ? Number(((runs / balls) * 6).toFixed(2)) : 0
}

function otherTeam(match, team) {
  return match.homeTeam.id === team.id ? match.awayTeam : match.homeTeam
}

/* -------------------------------------------------------------------------- */
/* Scorecards                                                                 */
/* -------------------------------------------------------------------------- */

function buildStaticCard({ match, innings, inningsIndex, bowlingTeam }) {
  const rng = createRng(hashString(`${match.id}:${inningsIndex}:card`))
  const battingRoster = ROSTERS[innings.team.id] || []
  const bowlingRoster = ROSTERS[bowlingTeam.id] || []
  const runs = Number(innings.runs) || 0
  const wickets = Number(innings.wickets) || 0
  const totalBalls = oversToBalls(innings.overs)
  const allOut = wickets >= 10
  const battedCount = allOut ? 11 : Math.min(11, wickets + 2)

  const extrasTotal = Math.min(Math.max(0, runs - 2), randInt(rng, 5, 13))
  const extras = splitExtras(extrasTotal, rng)
  const battingPool = Math.max(0, runs - extras.total)

  const bowlerNames = shuffle(bowlingRoster, rng).slice(0, 5)
  const ballsPerBowler = splitCapped(totalBalls, bowlerNames.length, 24, rng)
  const conceded = Math.max(0, runs - extras.byes - extras.legByes)
  const runsPerBowler = splitInt(
    conceded,
    ballsPerBowler.map((value) => Math.max(value, 6) + rng() * 3),
  )
  const wicketsPerBowler = Array(bowlerNames.length).fill(0)
  const bowlingSlots = ballsPerBowler
    .map((value, index) => (value > 0 ? index : -1))
    .filter((index) => index >= 0)
  for (let w = 0; w < wickets && bowlingSlots.length; w++) {
    const slot = bowlingSlots[Math.floor(rng() * bowlingSlots.length)]
    wicketsPerBowler[slot] += 1
  }
  const bowling = bowlerNames.map((name, index) => ({
    name,
    overs: ballsToOversNumber(ballsPerBowler[index]),
    maidens: 0,
    runs: runsPerBowler[index] || 0,
    wickets: wicketsPerBowler[index],
  }))

  const battingWeights = Array.from({ length: battedCount }, (_, index) => {
    if (index < 2) return 2.6 + rng() * 1.6
    if (index < 6) return 1.4 + rng() * 1.8
    return 0.4 + rng() * 0.9
  })
  const runsPerBatter = splitInt(battingPool, battingWeights)
  const ballsPerBatter =
    totalBalls > 0
      ? splitInt(totalBalls, battingWeights.map((weight) => weight * (0.6 + rng() * 0.5)))
      : Array(battedCount).fill(0)
  const wicketCredits = shuffle(
    bowling.flatMap((entry) => Array.from({ length: entry.wickets }, () => entry.name)),
    rng,
  )
  const fallbackBowlers = bowling.map((entry) => entry.name)

  const batting = []
  for (let i = 0; i < battedCount; i++) {
    const notOut = !allOut && i >= wickets
    const batterRuns = runsPerBatter[i] || 0
    const creditedBowler = wicketCredits[i] || fallbackBowlers[Math.floor(rng() * fallbackBowlers.length)]
    batting.push({
      name: battingRoster[i] || `Batter ${i + 1}`,
      dismissal: notOut ? null : pickDismissal(rng, creditedBowler, bowlingRoster),
      runs: batterRuns,
      balls: ballsPerBatter[i] || 0,
      fours: statFours(batterRuns),
      sixes: statSixes(batterRuns),
      notOut,
      onStrike: false,
    })
  }

  return {
    inningsIndex,
    teamId: innings.team.id,
    team: innings.team,
    label: innings.label,
    total: { runs, wickets, overs: Number(innings.overs) || 0 },
    batting,
    didNotBat: battingRoster.slice(battedCount),
    extras,
    bowling,
  }
}

function buildLiveModel(match) {
  const index = match.innings.length - 1
  const innings = match.innings[index]
  const live = match.live
  const battingTeam = getTeamById(match, live.battingTeamId) || innings.team
  const bowlingTeam = getTeamById(match, live.bowlingTeamId) || otherTeam(match, battingTeam)
  const battingRoster = ROSTERS[battingTeam.id] || []
  const bowlingRoster = ROSTERS[bowlingTeam.id] || []
  const rng = createRng(hashString(`${match.id}:live-model`))

  const runs = Number(innings.runs) || 0
  const wickets = Number(innings.wickets) || 0
  const balls = oversToBalls(innings.overs)
  const batters = (live.batters || []).map((batter) => ({
    ...batter,
    fours: batter.fours || 0,
    sixes: batter.sixes || 0,
  }))
  const liveNames = batters.map((batter) => batter.name)
  const knownLast = parseLastWicket(live.lastWicket)
  const liveRuns = batters.reduce((sum, batter) => sum + batter.runs, 0)
  const liveBalls = batters.reduce((sum, batter) => sum + batter.balls, 0)
  const knownRuns = knownLast ? knownLast.runs : 0
  const knownBalls = knownLast ? knownLast.balls : 0
  const remainingCount = Math.max(0, wickets - (knownLast ? 1 : 0))
  const available = Math.max(0, runs - liveRuns - knownRuns)

  let extrasTotal
  if (remainingCount === 0) {
    extrasTotal = available
  } else {
    extrasTotal = Math.max(0, Math.min(Math.max(0, available - remainingCount), randInt(rng, 3, 8)))
  }
  const extras = splitExtras(extrasTotal, rng)
  const remainingRuns = Math.max(0, available - extrasTotal)
  const dismissedPool = battingRoster.filter(
    (name) => !liveNames.includes(name) && (!knownLast || name !== knownLast.name),
  )
  const otherDismissedNames = shuffle(dismissedPool, rng).slice(0, remainingCount)
  const otherRuns = remainingCount
    ? splitInt(
        remainingRuns,
        otherDismissedNames.map(() => 0.5 + rng()),
      )
    : []
  const remainingBalls = Math.max(0, balls - liveBalls)
  const otherBalls = remainingCount
    ? splitInt(
        Math.max(0, remainingBalls - knownBalls),
        otherDismissedNames.map(() => 0.5 + rng()),
      )
    : []

  const currentBowler = live.bowler ? { ...live.bowler } : null
  const currentBowlerName = currentBowler?.name
  const currentBowlerBalls = currentBowler ? oversToBalls(currentBowler.overs) : 0
  const otherBowlerNames = shuffle(
    bowlingRoster.filter((name) => name !== currentBowlerName),
    rng,
  ).slice(0, 5)
  const otherBowlerBalls = splitCapped(
    Math.max(0, balls - currentBowlerBalls),
    otherBowlerNames.length || 1,
    24,
    rng,
  )
  const conceded = Math.max(0, runs - extras.byes - extras.legByes)
  const currentBowlerRuns = currentBowler ? currentBowler.runs : 0
  const currentBowlerWickets = currentBowler ? currentBowler.wickets : 0
  const otherBowlerRuns = splitInt(
    Math.max(0, conceded - currentBowlerRuns),
    otherBowlerBalls.map((value) => value + 6),
  )
  const otherBowlerWickets = splitInt(
    Math.max(0, wickets - currentBowlerWickets),
    otherBowlerBalls.map((value) => value + 12),
  )
  const bowlers = otherBowlerNames.map((name, i) => ({
    name,
    balls: otherBowlerBalls[i] || 0,
    maidens: 0,
    runs: otherBowlerRuns[i] || 0,
    wickets: otherBowlerWickets[i] || 0,
  }))
  if (currentBowler) {
    bowlers.push({
      name: currentBowler.name,
      balls: currentBowlerBalls,
      maidens: currentBowler.maidens || 0,
      runs: currentBowlerRuns,
      wickets: currentBowlerWickets,
    })
  }
  const currentBowlerIndex = Math.max(0, bowlers.length - 1)
  const dismissalBowlers = bowlers.map((entry) => entry.name)
  const wicketCredits = shuffle(
    bowlers.flatMap((entry) => Array.from({ length: entry.wickets }, () => entry.name)),
    rng,
  )

  if (knownLast) {
    const takenBy = bowlers.find((entry) =>
      String(knownLast.dismissal || '').toLowerCase().includes(lastName(entry.name).toLowerCase()),
    )
    const creditIndex = takenBy ? wicketCredits.indexOf(takenBy.name) : -1
    if (creditIndex >= 0) wicketCredits.splice(creditIndex, 1)
  }

  const dismissed = otherDismissedNames.map((name, i) => {
    const batterRuns = otherRuns[i] || 0
    const creditedBowler =
      wicketCredits[i] || dismissalBowlers[i % Math.max(1, dismissalBowlers.length)] || 'Bowler'
    return {
      name,
      dismissal: pickDismissal(rng, creditedBowler, bowlingRoster),
      runs: batterRuns,
      balls: otherBalls[i] || 0,
      fours: statFours(batterRuns),
      sixes: statSixes(batterRuns),
    }
  })
  if (knownLast) {
    dismissed.push({
      name: knownLast.name,
      dismissal: knownLast.dismissal || pickDismissal(rng, bowlers[currentBowlerIndex]?.name || 'Bowler', bowlingRoster),
      runs: knownRuns,
      balls: Math.min(knownBalls, remainingBalls),
      fours: statFours(knownRuns),
      sixes: statSixes(knownRuns),
    })
  }

  const usedNames = new Set([...liveNames, ...otherDismissedNames, ...(knownLast ? [knownLast.name] : [])])
  const didNotBat = battingRoster.filter((name) => !usedNames.has(name))

  const recentBalls = (live.recentBalls || []).map((entry) => ({ ...entry }))
  const momentum = buildMomentum({
    runs,
    wickets,
    balls,
    seed: hashString(`${match.id}:momentum`),
  })

  // Anchor the in-progress over on the deliveries the feed actually knows about.
  const lastEntry = momentum[momentum.length - 1]
  if (lastEntry && recentBalls.length) {
    const ballsThisOver = balls % 6 === 0 ? 6 : balls % 6
    const legalTail = recentBalls.filter((entry) => !entry.wide).slice(-ballsThisOver)
    const currentOverRuns = legalTail.reduce((sum, entry) => sum + (Number(entry.runs) || 0), 0)
    const currentOverWickets = legalTail.filter((entry) => entry.wicket).length
    const difference = currentOverRuns - lastEntry.runs
    lastEntry.runs = currentOverRuns
    lastEntry.wickets = currentOverWickets
    lastEntry.edge = computeEdge(lastEntry)
    const previousEntry = momentum[momentum.length - 2]
    if (previousEntry && difference !== 0) {
      previousEntry.runs = Math.max(0, previousEntry.runs - difference)
      previousEntry.edge = computeEdge(previousEntry)
    }
  }

  return {
    inningsIndex: index,
    battingTeamId: battingTeam.id,
    bowlingTeamId: bowlingTeam.id,
    battingTeam,
    bowlingTeam,
    label: innings.label,
    runs,
    wickets,
    balls,
    extras,
    dismissed,
    batters,
    didNotBat,
    bowlers,
    currentBowlerIndex,
    recentBalls,
    chase: live.chase ? { ...live.chase } : null,
    projection: typeof live.projection === 'number' ? live.projection : null,
    currentRate: Number(live.currentRate) || 0,
    winProbability: live.winProbability ? { ...live.winProbability } : null,
    lastWicket: live.lastWicket ? { ...live.lastWicket } : null,
    momentum,
    seq: balls,
  }
}

function buildMomentum({ runs, wickets, balls, seed }) {
  const rng = createRng(seed)
  const entryCount = Math.ceil(Math.max(0, balls) / 6)
  if (!entryCount) return []
  const weights = Array.from({ length: entryCount }, (_, index) => {
    const ballsInOver = index === entryCount - 1 ? balls - index * 6 : 6
    if (ballsInOver >= 6) return 0.8 + rng() * 0.9
    return Math.max(0.15, (ballsInOver / 6) * (0.8 + rng() * 0.8))
  })
  const perOver = splitInt(Math.max(0, runs), weights)
  const entries = perOver.map((overRuns, index) => ({ over: index + 1, runs: overRuns, wickets: 0, edge: 0 }))
  for (let w = 0; w < Math.max(0, wickets); w++) {
    entries[Math.floor(rng() * entryCount)].wickets += 1
  }
  entries.forEach((entry) => {
    entry.edge = computeEdge(entry)
  })
  return entries
}

function buildLiveSeedCommentary(model) {
  const recent = model.recentBalls
  if (!recent.length) return []
  const startDelivery = model.balls - recent.length + 1
  const afterRuns = Array(recent.length)
  const afterWickets = Array(recent.length)
  let runningRuns = model.runs
  let runningWickets = model.wickets
  for (let i = recent.length - 1; i >= 0; i--) {
    afterRuns[i] = runningRuns
    afterWickets[i] = runningWickets
    runningRuns = Math.max(0, runningRuns - (Number(recent[i].runs) || 0))
    if (recent[i].wicket) runningWickets = Math.max(0, runningWickets - 1)
  }

  const onStrike = model.batters.find((batter) => batter.onStrike) || model.batters[0] || { name: 'Batter' }
  const bowlerName = model.bowlers[model.currentBowlerIndex]?.name || 'Bowler'
  const now = Date.now()
  const shortDismissal = model.lastWicket ? stripTrailingFigures(model.lastWicket.dismissal) : 'gone'

  return recent.map((entry, i) => {
    const delivery = startDelivery + i
    const wicket = Boolean(entry.wicket)
    const wide = Boolean(entry.wide)
    const runs = Number(entry.runs) || 0
    const batterName = wicket ? model.lastWicket?.batter || onStrike.name : onStrike.name
    return {
      id: `ball-${model.inningsIndex}-${delivery}`,
      inningsIndex: model.inningsIndex,
      seq: delivery,
      over: Math.ceil(delivery / 6),
      ball: ((delivery - 1) % 6) + 1,
      overs: ballNotation(delivery),
      label: wicket ? 'W' : wide ? 'wd' : String(runs),
      runs,
      boundary: !wide && runs >= 4,
      six: runs === 6,
      wicket,
      wide,
      text: describeBall({
        bowlerName,
        batterName,
        runs,
        wicket,
        wide,
        dismissalText: wicket ? `${shortDismissal} — ${batterName} goes` : undefined,
        variant: delivery,
      }),
      scoreAfter: `${afterRuns[i]}/${afterWickets[i]}`,
      batter: batterName,
      bowler: bowlerName,
      at: new Date(now - (recent.length - 1 - i) * 42000).toISOString(),
    }
  })
}

function buildPastCommentary({ match, innings, card, seedBase }) {
  const rng = createRng(seedBase)
  const totalBalls = oversToBalls(innings.overs)
  const windowSize = Math.min(12, totalBalls)
  if (!windowSize || !card) return []
  const startDelivery = totalBalls - windowSize + 1

  const outcomes = Array.from({ length: windowSize }, () => PAST_OUTCOMES[Math.floor(rng() * PAST_OUTCOMES.length)])
  const wicketsTotal = Number(innings.wickets) || 0
  const wicketCount = Math.min(wicketsTotal, Math.max(1, Math.floor(windowSize / 5)))
  const wicketSpots = new Set()
  let guard = 0
  while (wicketSpots.size < wicketCount && guard < 500) {
    wicketSpots.add(Math.floor(rng() * windowSize))
    guard += 1
  }
  const deliveries = outcomes.map((runs, i) => ({
    runs: wicketSpots.has(i) ? 0 : runs,
    wicket: wicketSpots.has(i),
  }))

  const afterRuns = Array(windowSize)
  const afterWickets = Array(windowSize)
  let runningRuns = Number(innings.runs) || 0
  let runningWickets = wicketsTotal
  for (let i = windowSize - 1; i >= 0; i--) {
    afterRuns[i] = runningRuns
    afterWickets[i] = runningWickets
    runningRuns = Math.max(0, runningRuns - deliveries[i].runs)
    if (deliveries[i].wicket) runningWickets = Math.max(0, runningWickets - 1)
  }

  const notOutBatter = card.batting.find((entry) => entry.notOut)
  const fallbackBatter = card.batting[card.batting.length - 1]
  const batterName = notOutBatter?.name || fallbackBatter?.name || 'Batter'
  const bowlingTeam = otherTeam(match, innings.team)
  const bowlerName = card.bowling[card.bowling.length - 1]?.name || ROSTERS[bowlingTeam.id]?.[0] || 'Bowler'
  const dismissed = card.batting.filter((entry) => !entry.notOut)
  let wicketCursor = 0
  const now = Date.now()

  return deliveries.map((entry, i) => {
    const delivery = startDelivery + i
    const wicket = entry.wicket
    const wicketBatter = wicket && dismissed.length ? dismissed[Math.min(wicketCursor++, dismissed.length - 1)] : null
    const textBatter = wicketBatter?.name || batterName
    return {
      id: `ball-${card.inningsIndex}-${delivery}`,
      inningsIndex: card.inningsIndex,
      isSynthetic: true,
      seq: delivery,
      over: Math.ceil(delivery / 6),
      ball: ((delivery - 1) % 6) + 1,
      overs: ballNotation(delivery),
      label: wicket ? 'W' : String(entry.runs),
      runs: entry.runs,
      boundary: !wicket && entry.runs >= 4,
      six: entry.runs === 6,
      wicket,
      wide: false,
      text: describeBall({
        bowlerName,
        batterName: textBatter,
        runs: entry.runs,
        wicket,
        dismissalText: wicket ? `${wicketBatter?.dismissal || `b ${lastName(bowlerName)}`} — ${textBatter} goes` : undefined,
        variant: delivery,
      }),
      scoreAfter: `${afterRuns[i]}/${afterWickets[i]}`,
      batter: textBatter,
      bowler: bowlerName,
      at: new Date(now - (windowSize - 1 - i) * 90000).toISOString(),
    }
  })
}

function buildLiveCard(state) {
  const model = state.liveModel
  const batting = [
    ...model.dismissed.map((entry) => ({
      name: entry.name,
      dismissal: entry.dismissal,
      runs: entry.runs,
      balls: entry.balls,
      fours: entry.fours,
      sixes: entry.sixes,
      notOut: false,
      onStrike: false,
    })),
    ...model.batters.map((batter) => ({
      name: batter.name,
      dismissal: null,
      runs: batter.runs,
      balls: batter.balls,
      fours: batter.fours || 0,
      sixes: batter.sixes || 0,
      notOut: true,
      onStrike: Boolean(batter.onStrike),
    })),
  ]

  return {
    inningsIndex: model.inningsIndex,
    teamId: model.battingTeamId,
    team: model.battingTeam,
    label: model.label,
    total: { runs: model.runs, wickets: model.wickets, overs: ballsToOversNumber(model.balls) },
    batting,
    didNotBat: [...model.didNotBat],
    extras: { ...model.extras },
    bowling: model.bowlers.map((entry) => ({
      name: entry.name,
      overs: ballsToOversNumber(entry.balls),
      maidens: entry.maidens,
      runs: entry.runs,
      wickets: entry.wickets,
    })),
  }
}

/* -------------------------------------------------------------------------- */
/* Scripted live simulation                                                   */
/* -------------------------------------------------------------------------- */

function rotateBowler(model) {
  if (model.bowlers.length <= 1) return
  let best = -1
  for (let i = 0; i < model.bowlers.length; i++) {
    if (i === model.currentBowlerIndex) continue
    const candidate = model.bowlers[i]
    if (candidate.balls >= 24) continue
    if (best === -1 || candidate.balls < model.bowlers[best].balls) best = i
  }
  if (best !== -1) model.currentBowlerIndex = best
}

function applyBall(state, scriptBall) {
  const model = state.liveModel
  if (!model || state.match.status !== 'live') return

  const strikerIndex = Math.max(0, model.batters.findIndex((batter) => batter.onStrike))
  const striker = model.batters[strikerIndex] || model.batters[0]
  if (!striker) return

  const isWide = Boolean(scriptBall.wide)
  const isLegal = !isWide
  const isWicket = Boolean(scriptBall.wicket) && isLegal
  const runs = isWide ? 1 : Number(scriptBall.runs) || 0
  const startsNewOver = isLegal && model.balls > 0 && model.balls % 6 === 0

  if (startsNewOver) rotateBowler(model)

  const deliveryNumber = model.balls + 1
  const oversLabel = ballNotation(deliveryNumber)
  const overGroup = Math.ceil(deliveryNumber / 6)
  const ballInOver = ((deliveryNumber - 1) % 6) + 1

  let momentumEntry = model.momentum[model.momentum.length - 1]
  if (startsNewOver || !momentumEntry) {
    momentumEntry = { over: overGroup, runs: 0, wickets: 0, edge: 0 }
    model.momentum.push(momentumEntry)
  }

  const bowler = model.bowlers[model.currentBowlerIndex] || model.bowlers[0] || { name: 'Bowler', balls: 0, maidens: 0, runs: 0, wickets: 0 }
  const strikerName = striker.name
  let dismissalShort = ''
  let dismissedRuns = 0

  if (isWicket) {
    striker.balls += 1
    dismissalShort = pickDismissal(state.eventRng, bowler.name, ROSTERS[model.bowlingTeamId] || [])
    dismissedRuns = striker.runs
    model.dismissed.push({
      name: striker.name,
      dismissal: dismissalShort,
      runs: striker.runs,
      balls: striker.balls,
      fours: striker.fours || 0,
      sixes: striker.sixes || 0,
    })
    model.wickets += 1
    model.lastWicket = {
      batter: striker.name,
      dismissal: `${dismissalShort} ${striker.runs} (${striker.balls})`,
      score: `${model.runs}/${model.wickets}`,
      over: oversLabel,
    }
    bowler.wickets += 1
    const incoming = model.didNotBat.shift()
    if (incoming) {
      model.batters[strikerIndex] = { name: incoming, runs: 0, balls: 0, fours: 0, sixes: 0, onStrike: true }
    } else {
      model.batters[strikerIndex] = { ...striker, onStrike: false }
    }
    model.batters.forEach((batter, index) => {
      if (index !== strikerIndex) batter.onStrike = false
    })
  } else if (isWide) {
    model.extras.wides += 1
    model.extras.total += 1
  } else {
    striker.runs += runs
    striker.balls += 1
    if (runs === 4) striker.fours = (striker.fours || 0) + 1
    if (runs === 6) striker.sixes = (striker.sixes || 0) + 1
    if (runs % 2 === 1) {
      const otherIndex = model.batters.findIndex((_, index) => index !== strikerIndex)
      if (otherIndex >= 0) {
        model.batters[strikerIndex].onStrike = false
        model.batters[otherIndex].onStrike = true
      }
    }
  }

  bowler.runs += runs
  if (isLegal) {
    model.balls += 1
    bowler.balls += 1
  }
  model.runs += runs
  momentumEntry.runs += runs
  if (isWicket) momentumEntry.wickets += 1
  momentumEntry.edge = computeEdge(momentumEntry)

  model.recentBalls.push({
    label: isWicket ? 'W' : isWide ? 'wd' : String(runs),
    runs,
    boundary: !isWide && runs >= 4,
    six: !isWide && runs === 6,
    wicket: isWicket,
    wide: isWide,
  })
  model.recentBalls = model.recentBalls.slice(-6)

  model.seq += 1
  state.commentary.push({
    id: `ball-${model.inningsIndex}-${model.seq}`,
    inningsIndex: model.inningsIndex,
    seq: model.seq,
    over: overGroup,
    ball: ballInOver,
    overs: oversLabel,
    label: isWicket ? 'W' : isWide ? 'wd' : String(runs),
    runs,
    boundary: !isWide && runs >= 4,
    six: !isWide && runs === 6,
    wicket: isWicket,
    wide: isWide,
    text: describeBall({
      bowlerName: bowler.name,
      batterName: strikerName,
      runs,
      wicket: isWicket,
      wide: isWide,
      dismissalText: isWicket ? `${dismissalShort} — ${strikerName} goes for ${dismissedRuns}` : undefined,
      variant: model.seq,
    }),
    scoreAfter: `${model.runs}/${model.wickets}`,
    batter: strikerName,
    bowler: bowler.name,
    at: new Date().toISOString(),
  })

  const innings = state.match.innings[model.inningsIndex]
  innings.runs = model.runs
  innings.wickets = model.wickets
  innings.overs = ballsToOversNumber(model.balls)

  const live = state.match.live
  live.batters = model.batters.map((batter) => ({ ...batter }))
  live.bowler = {
    name: bowler.name,
    overs: ballsToOversNumber(bowler.balls),
    maidens: bowler.maidens || 0,
    runs: bowler.runs,
    wickets: bowler.wickets,
  }
  live.lastWicket = model.lastWicket
  live.recentBalls = model.recentBalls
  live.currentRate = rateFrom(model.runs, model.balls)
  if (model.chase) {
    const ballsRemaining = Math.max(0, TOTAL_BALLS - model.balls)
    const runsNeeded = Math.max(0, model.chase.target - model.runs)
    live.chase = {
      target: model.chase.target,
      runsNeeded,
      ballsRemaining,
      requiredRate: ballsRemaining > 0 ? Number(((runsNeeded / ballsRemaining) * 6).toFixed(2)) : 0,
    }
  } else {
    live.projection = Math.round(live.currentRate * OVERS_PER_INNINGS) || 0
  }

  const chased = model.chase ? model.runs >= model.chase.target : false
  const allOut = model.wickets >= 10
  const oversDone = model.balls >= TOTAL_BALLS
  if (chased || allOut || oversDone) {
    state.match.status = 'completed'
    const battingWon = chased || (!model.chase && !allOut)
    let text
    if (chased) {
      const margin = 10 - model.wickets
      text = `${model.battingTeam.name} won by ${margin} ${margin === 1 ? 'wicket' : 'wickets'}`
    } else if (!model.chase) {
      text = `${model.battingTeam.name} finished on ${model.runs}/${model.wickets}`
    } else {
      const margin = model.chase.target - model.runs
      text = `${model.bowlingTeam.name} won by ${margin} ${margin === 1 ? 'run' : 'runs'}`
    }
    state.match.result = { winnerTeamId: battingWon ? model.battingTeam.id : model.bowlingTeam.id, text }
  }
}

function syncSteps(state) {
  if (typeof window === 'undefined') return
  const script = state.script || []
  if (!script.length || state.clientStartAt == null) return
  const target = Math.min(script.length, Math.floor((Date.now() - state.clientStartAt) / BALL_INTERVAL_MS))
  while (state.step < target && state.match.status === 'live') {
    applyBall(state, script[state.step])
    state.step += 1
    const extras = state.chatScript.filter((item) => item.step === state.step)
    for (const extra of extras) {
      state.chatExtras.push({
        ...extra.message,
        id: `live-${state.match.id}-${state.step}-${state.chatExtras.length}`,
        at: new Date().toISOString(),
        mine: false,
      })
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Predictions, chat, leaderboard                                             */
/* -------------------------------------------------------------------------- */

function createPrediction(match) {
  const rng = createRng(hashString(`${match.id}:prediction`))
  const home = match.homeTeam
  const away = match.awayTeam
  const options = [
    { id: home.id, label: home.shortName, votes: randInt(rng, 240, 520) },
    { id: away.id, label: away.shortName, votes: randInt(rng, 220, 480) },
  ]
  let status = 'open'
  let question = 'Who wins this one?'
  let resultOptionId = null
  if (match.status === 'live') question = 'Who wins from here?'
  if (match.status === 'completed') {
    status = 'resolved'
    question = 'Who lifts the points?'
    resultOptionId = match.result?.winnerTeamId || null
    if (resultOptionId) {
      const winnerOption = options.find((option) => option.id === resultOptionId)
      if (winnerOption) winnerOption.votes += randInt(rng, 90, 180)
    }
  }
  return { id: `${match.id}-winner`, question, status, options, resultOptionId, userVote: null }
}

function publicPrediction(prediction) {
  const totalVotes = prediction.options.reduce((sum, option) => sum + (Number(option.votes) || 0), 0)
  return {
    id: prediction.id,
    question: prediction.question,
    status: prediction.status,
    options: prediction.options.map((option) => ({ ...option })),
    totalVotes,
    resultOptionId: prediction.resultOptionId,
    userVote: prediction.userVote,
  }
}

function createLeaderboard(match) {
  const rng = createRng(hashString(`${match.id}:leaderboard`))
  return devLeaderboard
    .map((entry) => ({
      id: entry.id,
      name: entry.name,
      handle: entry.handle,
      initials: entry.initials,
      team: entry.team,
      points: entry.points,
      matchPoints: randInt(rng, 120, 340),
    }))
    .sort((a, b) => b.matchPoints - a.matchPoints)
    .slice(0, 8)
    .map((entry, index) => ({ ...entry, rank: index + 1 }))
}

function fanMessage(fan, text) {
  return {
    author: fan.name,
    initials: fan.initials,
    tone: fan.team?.tone || 'ice',
    text,
    mine: false,
  }
}

function buildSeedChat(match, now) {
  const live = match.live
  const batting = live ? getTeamById(match, live.battingTeamId) : null
  const home = match.homeTeam.shortName
  const away = match.awayTeam.shortName
  let texts

  if (match.status === 'live') {
    texts = [
      batting ? `${batting.shortName} are making a proper game of this.` : 'This is a proper contest.',
      live?.chase
        ? `${batting?.shortName || home} need ${live.chase.runsNeeded} from ${live.chase.ballsRemaining}. Pressure cricket.`
        : `Can ${batting?.shortName || home} bat through without losing another?`,
      'That last over felt like a turning point.',
      'Who bowls the penultimate over for you?',
      `Come on ${batting?.shortName || home}!`,
    ]
  } else if (match.status === 'upcoming') {
    texts = [
      `${home} vs ${away} — this should be a good one.`,
      "Who's everyone backing tonight?",
      'Toss is going to matter with the dew around.',
      'Anyone else counting down to the first ball?',
    ]
  } else {
    texts = [
      'What a finish!',
      match.result?.text || 'That one will be remembered.',
      'Thought the chase was on for a moment there.',
      'Onto the next one. What a night.',
    ]
  }

  const offset = hashString(match.id) % 5
  return texts.map((text, index) => {
    const fan = devLeaderboard[(offset + index * 3) % devLeaderboard.length]
    return {
      ...fanMessage(fan, text),
      id: `seed-${match.id}-${index}`,
      at: new Date(now - (texts.length - index) * 70000 - 15000).toISOString(),
    }
  })
}

function buildChatScript(match) {
  if (match.status !== 'live') return []
  const first = devLeaderboard[7]
  const second = devLeaderboard[8]
  return [
    { step: 2, message: fanMessage(first, 'Momentum has totally swung here.') },
    { step: 5, message: fanMessage(second, "This is going to the last over, isn't it?") },
  ]
}

function allChat(state) {
  return [...state.seedChat, ...state.chatExtras, ...state.ownChat].sort(
    (a, b) => new Date(a.at).getTime() - new Date(b.at).getTime(),
  )
}

/* -------------------------------------------------------------------------- */
/* State + snapshots                                                          */
/* -------------------------------------------------------------------------- */

function createState(match) {
  const now = Date.now()
  const state = {
    match: clone(match),
    step: 0,
    script: LIVE_SCRIPTS[match.id] || [],
    clientStartAt: typeof window !== 'undefined' ? now : null,
    eventRng: createRng(hashString(`${match.id}:events`)),
    cards: [],
    commentary: [],
    momentum: [],
    liveModel: null,
    prediction: createPrediction(match),
    seedChat: buildSeedChat(match, now),
    chatExtras: [],
    chatScript: buildChatScript(match),
    ownChat: [],
    ownCounter: 0,
    leaderboard: createLeaderboard(match),
  }

  if (match.status === 'live' && match.live && match.innings.length) {
    state.liveModel = buildLiveModel(state.match)
    const liveIndex = state.liveModel.inningsIndex
    state.cards = state.match.innings.map((innings, index) => {
      if (index === liveIndex) return null
      return buildStaticCard({
        match: state.match,
        innings,
        inningsIndex: index,
        bowlingTeam: otherTeam(state.match, innings.team),
      })
    })
    state.commentary = buildLiveSeedCommentary(state.liveModel)
    state.momentum = state.liveModel.momentum
  } else if (match.status === 'completed' && match.innings.length) {
    state.cards = state.match.innings.map((innings, index) =>
      buildStaticCard({
        match: state.match,
        innings,
        inningsIndex: index,
        bowlingTeam: otherTeam(state.match, innings.team),
      }),
    )
    const lastIndex = state.match.innings.length - 1
    const lastInnings = state.match.innings[lastIndex]
    state.commentary = buildPastCommentary({
      match: state.match,
      innings: lastInnings,
      card: state.cards[lastIndex],
      seedBase: hashString(`${match.id}:past-commentary`),
    })
    state.momentum = buildMomentum({
      runs: lastInnings.runs,
      wickets: lastInnings.wickets,
      balls: oversToBalls(lastInnings.overs),
      seed: hashString(`${match.id}:momentum`),
    })
  }

  return state
}

function stampOverTotals(commentary, momentum, preferMomentum) {
  if (!commentary.length) return
  const groups = new Map()
  for (const entry of commentary) {
    if (!groups.has(entry.over)) groups.set(entry.over, [])
    groups.get(entry.over).push(entry)
  }
  for (const [over, entries] of groups) {
    const latest = entries.reduce((best, entry) => (entry.seq > best.seq ? entry : best), entries[0])
    const momentumEntry = preferMomentum ? momentum.find((item) => item.over === over) : null
    if (momentumEntry) {
      latest.overRuns = momentumEntry.runs
      latest.overWickets = momentumEntry.wickets
    } else {
      latest.overRuns = entries.reduce((sum, entry) => sum + (Number(entry.runs) || 0), 0)
      latest.overWickets = entries.filter((entry) => entry.wicket).length
    }
    for (const entry of entries) {
      if (entry !== latest) {
        delete entry.overRuns
        delete entry.overWickets
      }
    }
  }
}

function buildSnapshot(state) {
  const isLiveModel = Boolean(state.liveModel) && state.match.status === 'live'
  const scorecard = state.cards.map((card, index) => {
    if (isLiveModel && index === state.liveModel.inningsIndex) return buildLiveCard(state)
    return card
  }).filter(Boolean)

  stampOverTotals(state.commentary, state.momentum, isLiveModel)

  // Every snapshot is a fresh copy, like a real API response would be. The
  // simulated state keeps mutating behind it.
  return {
    match: clone(state.match),
    revision: state.step,
    updatedAt: new Date().toISOString(),
    commentary: state.commentary.map((entry) => ({ ...entry })),
    momentum: state.momentum.map((entry) => ({ ...entry })),
    scorecard: scorecard.map((card) => clone(card)),
    prediction: publicPrediction(state.prediction),
    chat: allChat(state).map((message) => ({ ...message })),
    leaderboard: state.leaderboard.map((entry) => ({ ...entry })),
  }
}

const stateCache = new Map()

function getState(matchId) {
  const id = String(matchId || '')
  let state = stateCache.get(id)
  if (!state) {
    const match = devMatches.find((item) => item.id === id)
    if (!match) {
      throw new ApiError('Match not found.', { status: 404, code: 'NOT_FOUND' })
    }
    state = createState(match)
    stateCache.set(id, state)
  }
  return state
}

/* -------------------------------------------------------------------------- */
/* Ask the match                                                              */
/* -------------------------------------------------------------------------- */

function buildAnswer(snapshot, question) {
  const match = snapshot.match
  const q = question.toLowerCase()
  const has = (...keys) => keys.some((key) => q.includes(key))
  const home = match.homeTeam
  const away = match.awayTeam
  const live = match.live
  const innings = match.innings || []
  const current = innings[innings.length - 1]
  const battingTeam = live ? getTeamById(match, live.battingTeamId) : null
  const bowlingTeam = live ? getTeamById(match, live.bowlingTeamId) : null

  if (match.status === 'upcoming') {
    const whenText = `${formatLongDate(match.startAt)} at ${formatMatchTime(match.startAt)} IST`
    if (has('when', 'start', 'what time', 'time')) {
      return {
        answer: `${home.name} vs ${away.name} (${match.stage}) starts on ${whenText} at ${match.venue}.`,
        followUps: ['Who are the favourites?', 'Where is it being played?'],
      }
    }
    if (has('where', 'venue', 'ground', 'played')) {
      return {
        answer: `${match.stage} is being played at ${match.venue}.${match.preview ? ` ${match.preview}` : ''}`,
        followUps: ['When does it start?', 'Who are the favourites?'],
      }
    }
    if (has('favourite', 'favorite', 'fancy', 'win', 'predict', 'backing', 'who')) {
      const prediction = snapshot.prediction
      if (prediction?.options?.length) {
        const total = prediction.totalVotes || 1
        const lead = [...prediction.options].sort((a, b) => b.votes - a.votes)[0]
        const team = getTeamById(match, lead.id)
        const share = Math.round((lead.votes / total) * 100)
        return {
          answer: `Fans are leaning towards ${team ? team.name : lead.label}: ${share}% of ${total.toLocaleString('en-IN')} votes so far. The toss and team sheets will sharpen the picture.`,
          followUps: ['When does it start?', 'Where is it being played?'],
        }
      }
    }
    return {
      answer: `${home.name} face ${away.name} in ${match.stage} of the ${match.league}, starting ${whenText} at ${match.venue}. The first ball is still to come, so there is no live score yet.`,
      followUps: ['When does it start?', 'Who are the favourites?'],
    }
  }

  if (match.status === 'completed') {
    const resultText = match.result?.text || 'The match is complete.'
    const summary = innings
      .map((entry) => `${entry.team.shortName} ${entry.runs}/${entry.wickets} (${formatOvers(entry.overs)})`)
      .join(' · ')
    if (has('who won', 'winner', 'result', 'won', 'who')) {
      return {
        answer: `${resultText}. ${summary}.`,
        followUps: ['Where was it played?', 'What was the momentum like?'],
      }
    }
    if (has('where', 'venue', 'ground', 'played')) {
      return {
        answer: `${match.stage} was played at ${match.venue}.${match.toss ? ` ${match.toss}` : ''}`,
        followUps: ['Who won?', 'What was the momentum like?'],
      }
    }
    if (has('momentum', 'swing', 'decided', 'turning')) {
      const entries = snapshot.momentum || []
      if (entries.length) {
        const best = [...entries].sort((a, b) => b.edge - a.edge)[0]
        const worst = [...entries].sort((a, b) => a.edge - b.edge)[0]
        return {
          answer: `${current?.team.name || 'The batting side'} did their best work in over ${best.over} (${best.runs} runs) and were squeezed hardest in over ${worst.over} (${worst.runs} runs${worst.wickets ? `, ${worst.wickets} wicket${worst.wickets > 1 ? 's' : ''}` : ''}).`,
          followUps: ['Who won?', 'Where was it played?'],
        }
      }
    }
    return {
      answer: `${resultText} ${summary}. Ask about the result, the venue, or the momentum to dig in.`,
      followUps: ['Who won?', 'Where was it played?'],
    }
  }

  if (has('need', 'chase', 'target', 'require')) {
    if (live.chase) {
      const striker = (live.batters || []).find((batter) => batter.onStrike) || live.batters?.[0]
      return {
        answer: `${battingTeam.name} need ${live.chase.runsNeeded} runs from ${live.chase.ballsRemaining} balls at ${Number(live.chase.requiredRate).toFixed(2)} an over. They are ${current.runs}/${current.wickets} after ${formatOvers(current.overs)} overs${striker ? `, with ${striker.name} on strike on ${striker.runs} off ${striker.balls}` : ''}.`,
        followUps: ['Who is the favourite now?', 'Who has the momentum?'],
      }
    }
    return {
      answer: `${battingTeam.name} are ${current.runs}/${current.wickets} after ${formatOvers(current.overs)} overs, scoring at ${Number(live.currentRate).toFixed(2)} an over. There is no chase on — they are setting the total.`,
      followUps: ['Who has the momentum?', 'How is the bowler going?'],
    }
  }

  if (has('favourite', 'favorite', 'who wins', 'who will win', 'probability', 'likely')) {
    const wp = live.winProbability
    if (wp) {
      const batShare = Number(wp.batting)
      const bowlShare = Number(wp.bowling)
      const leader = batShare >= bowlShare ? battingTeam : bowlingTeam
      return {
        answer: `The win probability model makes ${leader.name} favourites: ${batShare}% ${battingTeam.shortName} to ${bowlShare}% ${bowlingTeam.shortName}. It shifts with every dot ball and boundary from here.`,
        followUps: ['What do they need from here?', 'Who has the momentum?'],
      }
    }
  }

  if (has('momentum', 'ahead', 'pressure', 'on top')) {
    const entries = snapshot.momentum || []
    const active = entries[entries.length - 1]
    if (active) {
      const side = active.edge >= 0 ? battingTeam : bowlingTeam
      const read = Math.abs(active.edge) <= 6 ? 'The over was an even scrap.' : `${side.shortName} shaded it.`
      return {
        answer: `Over ${active.over}: ${active.runs} runs${active.wickets ? ` and ${active.wickets} wicket${active.wickets > 1 ? 's' : ''}` : ', no wickets'}. ${read} The momentum bar is leaning ${active.edge >= 0 ? 'to the batting side' : 'to the bowling side'}.`,
        followUps: ['How is the bowler going?', 'Who is the favourite now?'],
      }
    }
    return {
      answer: 'There is no momentum data yet — the innings has only just started.',
      followUps: ['What is the score?'],
    }
  }

  if (has('bowler', 'bowling', 'economy', 'spell')) {
    const bowler = live.bowler
    if (bowler) {
      const bowlerBalls = oversToBalls(bowler.overs)
      const economy = bowlerBalls > 0 ? ((bowler.runs / bowlerBalls) * 6).toFixed(2) : '0.00'
      const pressure = live.chase && live.chase.ballsRemaining <= 24 ? 'These are the overs that decide it.' : 'The captain will want one more spell from him.'
      return {
        answer: `${bowler.name} is bowling for ${bowlingTeam.name}: ${bowler.overs}-${bowler.maidens}-${bowler.runs}-${bowler.wickets} at ${economy} an over. ${pressure}`,
        followUps: ['Who is batting well?', 'Who has the momentum?'],
      }
    }
  }

  if (has('batter', 'batting', 'striker', 'crease', 'bat well')) {
    const batters = live.batters || []
    if (batters.length) {
      const list = batters
        .map((batter) => `${batter.name}${batter.onStrike ? '*' : ''} ${batter.runs} (${batter.balls})`)
        .join(' and ')
      return {
        answer: `${list} are at the crease. ${battingTeam.name} are ${current.runs}/${current.wickets} after ${formatOvers(current.overs)} overs.`,
        followUps: ['How is the bowler going?', 'What do they need from here?'],
      }
    }
  }

  if (has('wicket', 'out', 'dismissal')) {
    const lastWicket = live.lastWicket
    if (lastWicket) {
      return {
        answer: `The last wicket was ${lastWicket.batter}, ${stripTrailingFigures(lastWicket.dismissal)}. ${battingTeam.name} were ${lastWicket.score} at ${lastWicket.over} overs.`,
        followUps: ['How is the bowler going?', 'Who is the favourite now?'],
      }
    }
  }

  if (has('score', 'how many', 'innings', 'total')) {
    const list = innings
      .map((entry) => `${entry.team.name} ${entry.runs}/${entry.wickets} (${formatOvers(entry.overs)} ov)`)
      .join('; ')
    return {
      answer: `${list}. ${battingTeam.name} are scoring at ${Number(live.currentRate).toFixed(2)} an over.`,
      followUps: ['What do they need from here?', 'Who has the momentum?'],
    }
  }

  if (has('venue', 'where', 'toss')) {
    return {
      answer: `${match.stage} is at ${match.venue}.${match.toss ? ` ${match.toss}` : ''}`,
      followUps: ['What is the score?', 'Who is the favourite now?'],
    }
  }

  const fallback = live.chase
    ? `${battingTeam.name} need ${live.chase.runsNeeded} from ${live.chase.ballsRemaining} balls. They are ${current.runs}/${current.wickets} after ${formatOvers(current.overs)} overs, with ${live.bowler?.name} into his spell for ${bowlingTeam.name}.`
    : `${battingTeam.name} are ${current.runs}/${current.wickets} after ${formatOvers(current.overs)} overs against ${bowlingTeam.name}, scoring at ${Number(live.currentRate).toFixed(2)} an over.`
  return {
    answer: fallback,
    followUps: ['What do they need from here?', 'Who has the momentum?', 'Who is the favourite now?'],
  }
}

/* -------------------------------------------------------------------------- */
/* Public mock service functions                                              */
/* -------------------------------------------------------------------------- */

export async function mockGetMatchCentre(matchId) {
  const state = getState(matchId)
  syncSteps(state)
  return buildSnapshot(state)
}

export async function mockSendChatMessage(matchId, text) {
  const state = getState(matchId)
  syncSteps(state)
  if (state.match.status === 'completed') {
    throw new ApiError('Fan chat is closed for this match.', { status: 409, code: 'CHAT_CLOSED' })
  }
  await delay(220)
  state.ownCounter += 1
  const message = {
    id: `own-${state.match.id}-${state.ownCounter}`,
    author: 'You',
    initials: 'YO',
    tone: 'lime',
    text: text.slice(0, MAX_CHAT_LENGTH),
    at: new Date().toISOString(),
    mine: true,
  }
  state.ownChat.push(message)
  return { message }
}

export async function mockSubmitPrediction(matchId, optionId) {
  const state = getState(matchId)
  syncSteps(state)
  const prediction = state.prediction
  const option = prediction.options.find((item) => item.id === optionId)
  if (!option) {
    throw new ApiError('That prediction option is not available.', { status: 400, code: 'INVALID_OPTION' })
  }
  if (prediction.status !== 'open') {
    throw new ApiError('Predictions are locked for this match.', { status: 409, code: 'PREDICTION_LOCKED' })
  }
  if (prediction.userVote && prediction.userVote !== optionId) {
    throw new ApiError('Your pick is already locked in.', { status: 409, code: 'ALREADY_VOTED' })
  }
  await delay(280)
  if (!prediction.userVote) {
    prediction.userVote = optionId
    option.votes += 1
  }
  return { prediction: publicPrediction(prediction) }
}

export async function mockAskMatch(matchId, question) {
  const state = getState(matchId)
  syncSteps(state)
  const snapshot = buildSnapshot(state)
  await delay(700)
  return buildAnswer(snapshot, question)
}
