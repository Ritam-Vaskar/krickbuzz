import {
  getMatchBalls,
  getMatchById,
  getMatchScorecard,
  listMatches,
} from '../services/match.service.js'
import {
  createPrediction,
  recalculateLeaderboard,
  scoreOver,
} from '../services/prediction.service.js'
import { simulateMatchAction } from '../services/simulator.service.js'
import { aiService } from '../services/ai.service.js'

export async function getMatches(req, res) {
  const { status } = req.validated.query ?? {}
  const result = await listMatches({ status })
  res.status(200).json(result)
}

export async function getMatch(req, res) {
  const { id } = req.validated.params
  const result = await getMatchById(id)
  res.status(200).json(result)
}

export async function getBalls(req, res) {
  const { id } = req.validated.params
  const { since = 0, limit } = req.validated.query ?? {}
  const result = await getMatchBalls(id, { since, limit })
  res.status(200).json(result)
}

export async function getScorecard(req, res) {
  const { id } = req.validated.params
  const result = await getMatchScorecard(id)
  res.status(200).json(result)
}

export async function simulateMatch(req, res) {
  const { id } = req.validated.params
  const { action } = req.validated.body
  const result = await simulateMatchAction(id, action)
  res.status(200).json(result)
}

export async function submitPrediction(req, res) {
  const { id } = req.validated.params
  const { innings, over, bucket } = req.validated.body
  const result = await createPrediction({
    matchId: id,
    userId: req.auth.userId,
    innings,
    over,
    bucket,
  })
  res.status(201).json(result)
}

export async function getMatchLeaderboard(req, res) {
  const { id } = req.validated.params
  const result = await recalculateLeaderboard(id)
  res.status(200).json(result)
}

export async function askMatch(req, res) {
  const { id } = req.validated.params
  const { question } = req.validated.body
  const result = await aiService.askMatch(id, question)
  res.status(200).json(result)
}

export async function scoreOverPredictions(req, res) {
  const { id } = req.validated.params
  const { innings, over } = req.validated.body
  const result = await scoreOver({ matchId: id, innings, over })
  res.status(200).json(result)
}
