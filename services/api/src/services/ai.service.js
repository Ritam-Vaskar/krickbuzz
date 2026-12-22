import { env } from '../config/env.js'
import { prisma } from '../lib/prisma.js'
import { logger as defaultLogger } from '../lib/logger.js'
import { publishRealtimeMessage } from '../websocket/realtimeBridge.js'
import { redis } from '../lib/redis.js'
import { llmProvider } from './llm-provider.service.js'
import {
  ASK_INSTRUCTIONS,
  COMMENTARY_INSTRUCTIONS,
  SUMMARY_INSTRUCTIONS,
  askPrompt,
  commentaryPrompt,
  summaryPrompt,
} from './prompt-templates.service.js'
import { retrieveAskFacts, routeAskQuestion, templateAskAnswer } from './ai-facts.service.js'
import { calculateFromBalls, formatOvers } from './match.service.js'

function allowedNumbers(text) {
  return new Set(String(text).match(/\d+(?:\.\d+)?/g) ?? [])
}

function commentaryIsGrounded(text, facts) {
  const allowedText = [
    facts.runsOffBat,
    facts.extras,
    facts.totalRuns,
    facts.over,
  ].join(' ')
  const allowed = allowedNumbers(allowedText)
  const provided = allowedNumbers(text)
  for (const number of provided) {
    if (!allowed.has(number)) return false
  }
  if (facts.batter && !String(text).toLowerCase().includes(String(facts.batter).toLowerCase()) &&
      !facts.extraType && !facts.isWicket) return false
  return true
}

function summaryIsGrounded(text, highlights) {
  const allowed = new Set()
  for (const highlight of highlights) {
    for (const number of allowedNumbers(highlight.value)) allowed.add(number)
  }
  for (const number of allowedNumbers(text)) {
    if (!allowed.has(number)) return false
  }
  return text.split(/\n+/).filter((line) => line.trim()).length === 3
}

function commentaryFallback(ball) {
  const wicket = ball.isWicket ? `Wicket. ${ball.wicket?.batterName ?? ball.batterName} is out` : null
  if (wicket) return `${wicket} off ${ball.bowlerName}'s delivery.`
  if (ball.extraType) return `${ball.extraType.replace('_', ' ').toLowerCase()}: ${ball.totalRuns} runs from ${ball.batterName}'s or ${ball.bowlerName}'s delivery.`
  if (ball.runsOffBat === 4) return `Four by ${ball.batterName}.`
  if (ball.runsOffBat === 6) return `Six by ${ball.batterName}.`
  if (ball.runsOffBat === 0) return `No run. ${ball.bowlerName} to ${ball.batterName}.`
  return `${ball.runsOffBat} run${ball.runsOffBat === 1 ? '' : 's'} by ${ball.batterName}.`
}

function threeHighlights(calculated, innings) {
  const topScorer = [...calculated.batting].sort((a, b) => b.runs - a.runs)[0] ?? null
  const fours = calculated.batting.reduce((sum, batter) => sum + batter.fours, 0)
  const sixes = calculated.batting.reduce((sum, batter) => sum + batter.sixes, 0)
  const highlightList = [
    topScorer ? { label: 'top_scorer', value: `${topScorer.name} scored ${topScorer.runs} runs from ${topScorer.balls} balls` } : { label: 'top_scorer', value: 'No batter with recorded runs is available' },
    { label: 'innings_score', value: `${innings.runs} runs for ${innings.wickets} wickets after ${formatOvers(innings.legalBalls)} overs` },
    { label: 'boundaries', value: `${fours} fours and ${sixes} sixes` },
  ]
  return highlightList.slice(0, 3)
}

function answerContainsVerifiedFacts(answer, facts) {
  const normalized = String(answer).toLowerCase()
  switch (facts.type) {
    case 'TOP_SCORER':
      return normalized.includes(String(facts.topScorer).toLowerCase()) && normalized.includes(String(facts.runs))
    case 'CURRENT_BATTER':
      return !facts.currentBatter || normalized.includes(String(facts.currentBatter).toLowerCase())
    case 'CURRENT_BOWLER':
      return normalized.includes(String(facts.currentBowler).toLowerCase())
    case 'TOTAL_RUNS':
      return normalized.includes(String(facts.totalRuns)) && normalized.includes(String(facts.wickets))
    case 'WICKETS':
      return normalized.includes(String(facts.wickets))
    case 'RUN_RATE':
      return normalized.includes(String(facts.runRate))
    case 'BOUNDARIES':
      return normalized.includes(String(facts.fours)) && normalized.includes(String(facts.sixes))
    case 'LAST_OVER':
      return normalized.includes(String(facts.over)) && normalized.includes(String(facts.runs)) && normalized.includes(String(facts.wickets))
    case 'TARGET':
      return normalized.includes(String(facts.target)) && normalized.includes(String(facts.runsRequired))
    case 'BOWLING_FIGURES':
      return normalized.includes(String(facts.bowler).toLowerCase()) &&
        normalized.includes(String(facts.wickets)) &&
        normalized.includes(String(facts.runs))
    default:
      return false
  }
}

export function createAiService({
  provider = llmProvider,
  log = defaultLogger,
  realtimeRedis = redis,
} = {}) {
  async function generateCommentaryForBall(ballId) {
    const ball = await prisma.ball.findUnique({
      where: { id: ballId },
      include: { wicket: true, innings: true },
    })
    if (!ball) return null

    const row = await prisma.commentary.findUnique({
      where: { matchId_seq: { matchId: ball.matchId, seq: ball.seq } },
    })
    if (!row) return null

    const facts = {
      batter: ball.batterName,
      bowler: ball.bowlerName,
      runsOffBat: ball.runsOffBat,
      extras: ball.extras,
      extraType: ball.extraType,
      totalRuns: ball.totalRuns,
      isWicket: ball.isWicket,
      wicket: ball.wicket ? {
        batter: ball.wicket.batterName,
        dismissalType: ball.wicket.dismissalType,
        runs: ball.wicket.dismissedBatterRuns,
        balls: ball.wicket.dismissedBatterBalls,
      } : null,
      over: `${ball.overNumber}.${ball.ballNumber}`,
      legalDelivery: ball.legalDelivery,
    }
    const startedAt = Date.now()
    let text = commentaryFallback(facts)
    let fallbackUsed = true
    let aiModel = null
    try {
      if (provider?.generateText) {
        text = await provider.generateText({
          instructions: COMMENTARY_INSTRUCTIONS,
          prompt: commentaryPrompt(facts),
        })
        if (!commentaryIsGrounded(text, facts)) throw new Error('LLM commentary failed grounding validation.')
        if (text.length > 240) text = text.slice(0, 237).trimEnd() + '...'
        fallbackUsed = false
        aiModel = provider.model ?? env.ai.model
      }
    } catch (error) {
      text = commentaryFallback(facts)
      fallbackUsed = true
      log.warn('ai commentary failed; template fallback used', {
        feature: 'commentary',
        matchId: ball.matchId,
        seq: ball.seq,
        provider: provider?.model ?? env.ai.model,
        latencyMs: Date.now() - startedAt,
        errorName: error?.name ?? 'Error',
      })
    }

    const updated = await prisma.commentary.update({
      where: { id: row.id },
      data: {
        text,
        source: 'AI',
        aiStatus: 'COMPLETED',
        aiModel,
        generatedAt: new Date(),
        publishedAt: new Date(),
      },
    })

    await publishRealtimeMessage(realtimeRedis, {
      room: `match:${ball.matchId}`,
      frame: {
        type: 'match.commentary',
        data: {
          aiGenerated: true,
          matchId: ball.matchId,
          inningsId: ball.inningsId,
          seq: ball.seq,
          text: updated.text,
          source: 'AI',
          fallbackUsed,
        },
      },
    })

    log.info('ai commentary generated', {
      feature: 'commentary',
      provider: aiModel ?? 'template',
      model: aiModel ?? null,
      latencyMs: Date.now() - startedAt,
      fallbackUsed,
      matchId: ball.matchId,
      seq: ball.seq,
    })
    return updated
  }

  async function askMatch(matchId, question) {
    const route = routeAskQuestion(question)
    const facts = await retrieveAskFacts(matchId, route)
    if (!facts) {
      return { answer: 'I cannot answer that because the match was not found.' }
    }
    if (!facts.available) {
      return { answer: templateAskAnswer(facts) }
    }

    const fallback = templateAskAnswer(facts)
    const startedAt = Date.now()
    try {
      if (!provider?.generateText) return { answer: fallback }
      const answer = await provider.generateText({
        instructions: ASK_INSTRUCTIONS,
        prompt: askPrompt({ question, facts }),
      })
      if (!answerContainsVerifiedFacts(answer, facts)) {
        log.warn('ask the match provider answer failed grounding check; template answer used', {
          feature: 'ask',
          provider: provider.model ?? env.ai.model,
          latencyMs: Date.now() - startedAt,
          fallbackUsed: true,
          matchId,
          route,
        })
        return { answer: fallback }
      }
      log.info('ask the match answered', {
        feature: 'ask',
        provider: provider.model ?? env.ai.model,
        latencyMs: Date.now() - startedAt,
        fallbackUsed: false,
        matchId,
        route,
      })
      return { answer: answer.length > 1000 ? answer.slice(0, 997).trimEnd() + '...' : answer }
    } catch (error) {
      log.warn('ask the match provider failed; template answer used', {
        feature: 'ask',
        provider: provider?.model ?? env.ai.model,
        latencyMs: Date.now() - startedAt,
        fallbackUsed: true,
        matchId,
        route,
        errorName: error?.name ?? 'Error',
      })
      return { answer: fallback }
    }
  }

  async function generateInningsSummary(matchId, inningsId) {
    const innings = await prisma.innings.findUnique({
      where: { id: inningsId },
      include: { balls: { orderBy: { seq: 'asc' } } },
    })
    if (!innings) return null
    const calculated = calculateFromBalls([...innings.balls].sort((a, b) => a.seq - b.seq))
    const highlights = threeHighlights(calculated, {
      runs: calculated.runs,
      wickets: calculated.wickets,
      legalBalls: calculated.legalBalls,
    })

    const startedAt = Date.now()
    let text
    let fallbackUsed = true
    let aiModel = null
    try {
      if (provider?.generateText) {
        text = await provider.generateText({
          instructions: SUMMARY_INSTRUCTIONS,
          prompt: summaryPrompt({ highlights }),
        })
        const lines = text.split(/\n+/).map((line) => line.replace(/^\d+[.)]\s*/, '').trim()).filter(Boolean)
        if (lines.length !== 3) throw new Error('LLM summary did not contain exactly three highlights.')
        if (!summaryIsGrounded(text, highlights)) throw new Error('LLM summary failed grounding validation.')
        text = lines.map((line, index) => `${index + 1}. ${line}`).join('\n')
        fallbackUsed = false
        aiModel = provider.model ?? env.ai.model
      }
    } catch (error) {
      text = highlights.map((highlight, index) => `${index + 1}. ${highlight.value}.`).join('\n')
      log.warn('ai innings summary failed; template fallback used', {
        feature: 'innings_summary',
        matchId,
        inningsId,
        provider: provider?.model ?? env.ai.model,
        latencyMs: Date.now() - startedAt,
        fallbackUsed: true,
        errorName: error?.name ?? 'Error',
      })
    }

    if (!text) text = highlights.map((highlight, index) => `${index + 1}. ${highlight.value}.`).join('\n')

    const summary = await prisma.inningsSummary.upsert({
      where: { inningsId },
      update: {
        text,
        highlights,
        aiStatus: 'COMPLETED',
        aiModel,
        promptVersion: env.ai.promptVersion,
        fallbackUsed,
        generatedAt: new Date(),
      },
      create: {
        matchId,
        inningsId,
        text,
        highlights,
        source: 'AI',
        aiStatus: 'COMPLETED',
        aiModel,
        promptVersion: env.ai.promptVersion,
        fallbackUsed,
        generatedAt: new Date(),
      },
    })

    await publishRealtimeMessage(realtimeRedis, {
      room: `match:${matchId}`,
      frame: {
        type: 'match.innings_summary',
        data: { aiGenerated: true, matchId, inningsId, text: summary.text, highlights: summary.highlights, fallbackUsed },
      },
    })

    log.info('ai innings summary generated', {
      feature: 'innings_summary',
      provider: aiModel ?? 'template',
      latencyMs: Date.now() - startedAt,
      fallbackUsed,
      matchId,
      inningsId,
    })
    return summary
  }

  return { generateCommentaryForBall, askMatch, generateInningsSummary }
}

export const aiService = createAiService()
