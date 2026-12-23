import { prisma } from '../lib/prisma.js'
import { publicUserSelect } from '../repositories/user.repository.js'
import { externalSyncService } from '../services/external-sync.service.js'

export async function getOverview(req, res) {
  const [activeUsers, activeSessions, liveMatches] = await Promise.all([
    prisma.user.count({ where: { status: 'ACTIVE' } }),
    prisma.authSession.count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } }),
    prisma.match.count({ where: { status: 'LIVE' } }),
  ])

  res.status(200).json({
    overview: { activeUsers, activeSessions, liveMatches },
    operator: req.auth.user,
  })
}

export async function listUsers(req, res) {
  const users = await prisma.user.findMany({
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: publicUserSelect,
  })
  res.status(200).json({ users })
}

export async function controlSimulator(req, res) {
  const { action } = req.validated.body
  res.status(202).json({
    accepted: true,
    action,
    operatorId: req.auth.userId,
    acceptedAt: new Date().toISOString(),
  })
}

export async function syncExternalFixtures(_req, res) {
  const result = await externalSyncService.syncFixtures()
  res.status(200).json(result)
}

export async function pollExternalLiveMatches(_req, res) {
  const result = await externalSyncService.pollLiveMatches()
  res.status(200).json(result)
}
