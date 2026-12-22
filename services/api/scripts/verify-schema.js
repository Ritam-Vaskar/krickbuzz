import 'dotenv/config'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import argon2 from 'argon2'
import { prisma } from '../src/lib/prisma.js'
import { recordBall, ScoringError } from '../src/services/scoring.service.js'

const LIVE_MATCH_ID = 'match_demo_live_pnl_045'
const HISTORICAL_MATCH_ID = 'match_demo_historical_2025_final'
const ADMIN_EMAIL = process.env.SEED_ADMIN_EMAIL || 'admin@krikbuzz.live'
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD || 'KrikbuzzAdmin2026!'

const passed = []
function pass(label, detail = '') {
  passed.push(label)
  console.log(`PASS  ${label}${detail ? ` — ${detail}` : ''}`)
}

async function expectReject(fn, { code, contains } = {}) {
  let error = null
  try {
    await fn()
  } catch (caught) {
    error = caught
  }
  assert.ok(error, 'Expected the operation to be rejected')
  if (code) assert.equal(error.code, code, `Expected error code ${code}, got ${error.code}`)
  if (contains) {
    const haystack = `${error.message} ${JSON.stringify(error.meta ?? {})}`
    assert.ok(haystack.includes(contains), `Expected "${contains}" in error: ${haystack}`)
  }
  return error
}

function sha256(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

async function verifySeedAndAuth() {
  const admin = await prisma.user.findUnique({ where: { email: ADMIN_EMAIL } })
  assert.ok(admin, 'Admin account missing — run npm run db:seed first')
  assert.equal(admin.role, 'ADMIN')
  assert.ok(admin.passwordHash.startsWith('$argon2id$'), 'Password hash must be Argon2id')
  assert.equal(admin.passwordHash.includes(ADMIN_PASSWORD), false, 'Plaintext password must never be stored')
  assert.equal(await argon2.verify(admin.passwordHash, ADMIN_PASSWORD), true)
  pass('User: Argon2id admin account with FAN/ADMIN role enum', admin.email)

  const fan = await prisma.user.findUniqueOrThrow({ where: { email: process.env.SEED_FAN_EMAIL || 'fan@krikbuzz.live' } })

  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
  const familyId = `verify-family-${randomUUID()}`
  const sessionA = await prisma.authSession.create({
    data: {
      userId: fan.id,
      refreshTokenHash: sha256(randomUUID()),
      familyId,
      expiresAt: future,
      userAgent: 'verify-script/1.0',
      ipAddress: '127.0.0.1',
    },
  })
  const sessionB = await prisma.authSession.create({
    data: { userId: fan.id, refreshTokenHash: sha256(randomUUID()), familyId, expiresAt: future },
  })

  const active = await prisma.authSession.count({
    where: { userId: fan.id, revokedAt: null, expiresAt: { gt: new Date() } },
  })
  assert.ok(active >= 2, 'A user must be able to hold multiple active sessions')

  await expectReject(
    () =>
      prisma.authSession.create({
        data: { userId: fan.id, refreshTokenHash: sessionA.refreshTokenHash, familyId: 'other', expiresAt: future },
      }),
    { code: 'P2002' },
  )

  const sessionC = await prisma.authSession.create({
    data: { userId: fan.id, refreshTokenHash: sha256(randomUUID()), familyId, expiresAt: future },
  })
  await prisma.authSession.update({
    where: { id: sessionB.id },
    data: { revokedAt: new Date(), revokedReason: 'rotated', replacedBySessionId: sessionC.id },
  })
  const rotated = await prisma.authSession.findUniqueOrThrow({
    where: { id: sessionB.id },
    include: { replacedBySession: true },
  })
  assert.equal(rotated.replacedBySession.id, sessionC.id)
  const replacement = await prisma.authSession.findUniqueOrThrow({
    where: { id: sessionC.id },
    include: { replacesSession: true },
  })
  assert.equal(replacement.replacesSession.id, sessionB.id)
  assert.ok(rotated.revokedAt instanceof Date)

  const columns = await prisma.$queryRaw`
    SELECT column_name FROM information_schema.columns WHERE table_name = 'auth_sessions'
  `
  const columnNames = columns.map((column) => column.column_name)
  assert.ok(columnNames.includes('refresh_token_hash'))
  assert.equal(columnNames.includes('refresh_token'), false)
  pass('AuthSession: multiple active sessions, unique token hash, rotation link, revocation', familyId)

  await prisma.authSession.update({ where: { id: sessionB.id }, data: { replacedBySessionId: null } })
  await prisma.authSession.deleteMany({ where: { familyId } })

  // Cascade: deleting a user removes their sessions and notifications.
  const tempUser = await prisma.user.create({
    data: {
      email: `verify-${randomUUID()}@krikbuzz.live`,
      name: 'Verify User',
      passwordHash: 'not-a-real-hash',
      role: 'FAN',
    },
  })
  await prisma.authSession.create({
    data: {
      userId: tempUser.id,
      refreshTokenHash: sha256(randomUUID()),
      familyId: `verify-cascade-${randomUUID()}`,
      expiresAt: future,
    },
  })
  await prisma.notification.create({
    data: { userId: tempUser.id, title: 'Verify', body: 'Cascade check' },
  })
  await prisma.user.delete({ where: { id: tempUser.id } })
  assert.equal(await prisma.authSession.count({ where: { userId: tempUser.id } }), 0)
  assert.equal(await prisma.notification.count({ where: { userId: tempUser.id } }), 0)
  pass('Deletion: user delete cascades to auth sessions and notifications')

  return { admin, fan }
}

async function verifyMatchData() {
  const live = await prisma.match.findUniqueOrThrow({
    where: { id: LIVE_MATCH_ID },
    include: {
      homeTeam: true,
      awayTeam: true,
      innings: { orderBy: { inningsNumber: 'asc' } },
    },
  })
  assert.equal(live.status, 'LIVE')
  assert.equal(live.source, 'SIMULATOR')

  const historical = await prisma.match.findUniqueOrThrow({
    where: { id: HISTORICAL_MATCH_ID },
    include: { innings: { orderBy: { inningsNumber: 'asc' } } },
  })
  assert.equal(historical.status, 'HISTORICAL')
  assert.equal(historical.source, 'HISTORICAL')
  pass('Match: live SIMULATOR record and HISTORICAL archive kept distinct')

  const allBalls = await prisma.ball.findMany({
    where: { matchId: LIVE_MATCH_ID },
    orderBy: { seq: 'asc' },
  })
  assert.deepEqual(
    allBalls.map((ball) => ball.seq),
    Array.from({ length: allBalls.length }, (_, index) => index + 1),
    'Ball seq must be gapless and strictly increasing per match',
  )
  assert.ok(allBalls.every((ball) => ball.totalRuns === ball.runsOffBat + ball.extras))

  for (const innings of live.innings) {
    const balls = allBalls.filter((ball) => ball.inningsId === innings.id)
    const aggregate = balls.reduce(
      (sum, ball) => {
        sum.runs += ball.totalRuns
        sum.legalBalls += ball.legalDelivery ? 1 : 0
        sum.wickets += ball.isWicket ? 1 : 0
        sum.extras += ball.extras
        if (ball.extraType === 'WIDE') sum.wides += ball.extras
        return sum
      },
      { runs: 0, legalBalls: 0, wickets: 0, extras: 0, wides: 0 },
    )
    assert.equal(aggregate.runs, innings.runs)
    assert.equal(aggregate.legalBalls, innings.legalBalls)
    assert.equal(aggregate.wickets, innings.wickets)
    assert.equal(aggregate.extras, innings.extrasTotal)
    assert.equal(aggregate.wides, innings.extrasWides)

    const latestSnapshot = await prisma.scoreSnapshot.findFirstOrThrow({
      where: { inningsId: innings.id },
      orderBy: { revision: 'desc' },
    })
    assert.equal(latestSnapshot.revision, innings.revision)
    assert.equal(latestSnapshot.lastBallSeq, innings.lastBallSeq)
    assert.equal(latestSnapshot.runs, innings.runs)
    assert.equal(latestSnapshot.wickets, innings.wickets)
    assert.equal(latestSnapshot.legalBalls, innings.legalBalls)
  }
  pass('ScoreSnapshot: ball aggregates reconstruct innings totals', `${allBalls.length} deliveries`)

  const commentary = await prisma.commentary.findMany({ where: { matchId: LIVE_MATCH_ID } })
  assert.equal(commentary.length, allBalls.length)
  assert.ok(commentary.every((row) => typeof row.sourceBallId === 'string' && row.aiStatus))
  assert.ok(commentary.some((row) => row.aiStatus === 'COMPLETED'))
  assert.ok(commentary.some((row) => row.aiStatus === 'NOT_REQUESTED'))
  assert.ok(commentary.some((row) => row.aiStatus === 'PENDING'))
  pass('Commentary: every row references a source ball and carries AI generation status')

  const moderationStates = await prisma.chatMessage.groupBy({
    by: ['moderationStatus'],
    where: { matchId: LIVE_MATCH_ID },
    _count: { _all: true },
  })
  assert.ok(moderationStates.some((row) => row.moderationStatus === 'APPROVED'))
  assert.ok(moderationStates.some((row) => row.moderationStatus === 'PENDING'))
  pass('ChatMessage: moderation statuses persisted', moderationStates.map((r) => r.moderationStatus).join(', '))

  const outbox = await prisma.outboxEvent.findMany({ where: { aggregateId: LIVE_MATCH_ID } })
  assert.ok(outbox.length > 0)
  assert.ok(outbox.every((row) => row.eventId && row.type && row.payload && row.status))
  assert.ok(outbox.every((row) => Number.isInteger(row.retryCount) && row.createdAt && row.updatedAt))
  pass('OutboxEvent: eventId, type, payload, status, retryCount and timestamps present')

  return { live, historical, allBalls }
}

async function verifyConstraints({ fan, admin, live, historical }) {
  const innings2 = live.innings.find((innings) => innings.inningsNumber === 2)

  await expectReject(
    () =>
      prisma.prediction.create({
        data: {
          userId: fan.id,
          matchId: LIVE_MATCH_ID,
          inningsId: innings2.id,
          overNumber: 18,
          question: 'Duplicate prediction should be rejected',
          optionId: 'no',
        },
      }),
    { code: 'P2002' },
  )
  const adminPrediction = await prisma.prediction.create({
    data: {
      userId: admin.id,
      matchId: LIVE_MATCH_ID,
      inningsId: innings2.id,
      overNumber: 18,
      question: 'Different user, same over is allowed',
      optionId: 'yes',
    },
  })
  await prisma.prediction.delete({ where: { id: adminPrediction.id } })
  pass('Prediction: unique per (userId, inningsId, overNumber), shared across users')

  await expectReject(
    () =>
      prisma.ball.create({
        data: {
          matchId: LIVE_MATCH_ID,
          inningsId: innings2.id,
          seq: 1,
          overNumber: 0,
          ballNumber: 1,
          batterName: 'Duplicate Seq',
          bowlerName: 'Duplicate Seq',
          totalRuns: 0,
        },
      }),
    { code: 'P2002' },
  )
  pass('Ball: unique (matchId, seq) blocks duplicate replay rows')

  await expectReject(
    () =>
      prisma.$executeRaw`
        INSERT INTO "matches" ("id", "title", "status", "source", "start_at", "home_team_id", "away_team_id", "updated_at")
        VALUES (${`verify_bad_${randomUUID()}`}, 'Bad history', 'HISTORICAL'::"MatchStatus", 'SIMULATOR'::"EventSource", NOW(), ${live.homeTeamId}, ${live.awayTeamId}, NOW())
      `,
    { contains: 'matches_historical_status_source_check' },
  )
  pass('Match: check constraint rejects HISTORICAL status on a SIMULATOR record')

  await expectReject(
    () =>
      prisma.ball.create({
        data: {
          matchId: LIVE_MATCH_ID,
          inningsId: innings2.id,
          seq: 999999,
          overNumber: 0,
          ballNumber: 1,
          batterName: 'Bad Math',
          bowlerName: 'Bad Math',
          runsOffBat: 2,
          extras: 1,
          extraType: 'BYE',
          totalRuns: 5,
        },
      }),
    { contains: 'balls_totals_check' },
  )
  pass('Ball: check constraint rejects inconsistent totalRuns')

  await expectReject(() => prisma.team.delete({ where: { id: live.homeTeamId } }), { code: 'P2003' })
  pass('Team: delete restricted while referenced by matches')

  const fkRows = await prisma.$queryRaw`
    SELECT conname, confdeltype::text AS rule
    FROM pg_constraint
    WHERE contype = 'f' AND connamespace = 'public'::regnamespace
  `
  const rules = Object.fromEntries(fkRows.map((row) => [row.conname, row.rule]))
  assert.equal(rules.balls_match_id_fkey, 'c')
  assert.equal(rules.matches_home_team_id_fkey, 'r')
  assert.equal(rules.notifications_match_id_fkey, 'n')
  assert.equal(rules.auth_sessions_replaced_by_session_id_fkey, 'n')
  pass('Foreign keys: cascade, restrict and set-null rules applied as designed')
}

async function verifyScoringTransactions({ admin, live }) {
  const innings2 = live.innings.find((innings) => innings.inningsNumber === 2)

  const before = {
    match: await prisma.match.findUniqueOrThrow({ where: { id: LIVE_MATCH_ID } }),
    innings: await prisma.innings.findUniqueOrThrow({ where: { id: innings2.id } }),
    balls: await prisma.ball.count(),
    snapshots: await prisma.scoreSnapshot.count(),
    events: await prisma.matchEvent.count(),
    outbox: await prisma.outboxEvent.count(),
    commentary: await prisma.commentary.count(),
  }

  const result = await recordBall({
    matchId: LIVE_MATCH_ID,
    inningsId: innings2.id,
    batterName: 'Aryan Mehta',
    bowlerName: 'Luke Ferreira',
    nonStrikerName: 'Kabir Sen',
    runsOffBat: 1,
    eventId: 'verify-live-ball-1',
    source: 'SCORER',
    actorUserId: admin.id,
    commentaryText: 'Worked into the gap for a single.',
    commentarySource: 'AI',
    aiStatus: 'COMPLETED',
    aiModel: 'verify-model',
  })

  assert.equal(result.idempotent, false)
  assert.equal(result.ball.seq, before.match.lastBallSeq + 1)
  assert.equal(result.ball.totalRuns, 1)
  assert.equal(result.ball.overNumber, Math.floor(before.innings.legalBalls / 6))
  assert.equal(result.ball.ballNumber, (before.innings.legalBalls % 6) + 1)
  assert.equal(result.innings.runs, before.innings.runs + 1)
  assert.equal(result.snapshot.runs, before.innings.runs + 1)
  assert.equal(result.snapshot.lastBallId, result.ball.id)
  assert.equal(result.match.revision, before.match.revision + 1)
  assert.equal(result.matchEvent.ballId, result.ball.id)
  assert.equal(result.outboxEvent.status, 'PENDING')
  assert.equal(result.outboxEvent.aggregateId, LIVE_MATCH_ID)
  assert.equal(result.outboxEvent.payload.ballId, result.ball.id)
  assert.equal(result.commentary.sourceBallId, result.ball.id)
  assert.equal(result.commentary.aiStatus, 'COMPLETED')

  assert.equal(await prisma.ball.count(), before.balls + 1)
  assert.equal(await prisma.scoreSnapshot.count(), before.snapshots + 1)
  assert.equal(await prisma.matchEvent.count(), before.events + 1)
  assert.equal(await prisma.outboxEvent.count(), before.outbox + 1)
  assert.equal(await prisma.commentary.count(), before.commentary + 1)
  pass('Transaction: ball, innings, match, snapshot, match event, outbox event and commentary commit together')

  const replay = await recordBall({
    matchId: LIVE_MATCH_ID,
    inningsId: innings2.id,
    batterName: 'Aryan Mehta',
    bowlerName: 'Luke Ferreira',
    nonStrikerName: 'Kabir Sen',
    runsOffBat: 1,
    eventId: 'verify-live-ball-1',
    source: 'SCORER',
    actorUserId: admin.id,
  })
  assert.equal(replay.idempotent, true)
  assert.equal(replay.ball.id, result.ball.id)
  assert.equal(await prisma.ball.count(), before.balls + 1)
  pass('Idempotency: replaying the same ball eventId returns the original ball without new writes')

  const rollbackCounts = {
    balls: await prisma.ball.count(),
    snapshots: await prisma.scoreSnapshot.count(),
    events: await prisma.matchEvent.count(),
    outbox: await prisma.outboxEvent.count(),
    innings: await prisma.innings.findUniqueOrThrow({ where: { id: innings2.id } }),
    match: await prisma.match.findUniqueOrThrow({ where: { id: LIVE_MATCH_ID } }),
  }

  let rollbackError = null
  try {
    await recordBall({
      matchId: LIVE_MATCH_ID,
      inningsId: innings2.id,
      batterName: 'Aryan Mehta',
      bowlerName: 'Luke Ferreira',
      runsOffBat: 2,
      eventId: 'verify-rollback-ball',
      actorUserId: 'missing-user-triggers-fk-failure',
    })
  } catch (error) {
    rollbackError = error
  }
  assert.ok(rollbackError, 'Expected the failing transaction to throw')
  assert.equal(await prisma.ball.count(), rollbackCounts.balls)
  assert.equal(await prisma.scoreSnapshot.count(), rollbackCounts.snapshots)
  assert.equal(await prisma.matchEvent.count(), rollbackCounts.events)
  assert.equal(await prisma.outboxEvent.count(), rollbackCounts.outbox)
  const unchangedInnings = await prisma.innings.findUniqueOrThrow({ where: { id: innings2.id } })
  const unchangedMatch = await prisma.match.findUniqueOrThrow({ where: { id: LIVE_MATCH_ID } })
  assert.equal(unchangedInnings.runs, rollbackCounts.innings.runs)
  assert.equal(unchangedInnings.lastBallSeq, rollbackCounts.innings.lastBallSeq)
  assert.equal(unchangedMatch.lastBallSeq, rollbackCounts.match.lastBallSeq)
  assert.equal(await prisma.ball.count({ where: { eventId: 'verify-rollback-ball' } }), 0)
  pass('Transaction: failure after partial writes rolls back ball, score, snapshot and events')

  const seqBase = (await prisma.match.findUniqueOrThrow({ where: { id: LIVE_MATCH_ID } })).lastBallSeq
  const [concurrentA, concurrentB] = await Promise.all([
    recordBall({
      matchId: LIVE_MATCH_ID,
      inningsId: innings2.id,
      batterName: 'Aryan Mehta',
      bowlerName: 'Luke Ferreira',
      runsOffBat: 0,
      eventId: 'verify-concurrent-ball-1',
    }),
    recordBall({
      matchId: LIVE_MATCH_ID,
      inningsId: innings2.id,
      batterName: 'Aryan Mehta',
      bowlerName: 'Luke Ferreira',
      runsOffBat: 0,
      eventId: 'verify-concurrent-ball-2',
    }),
  ])
  assert.deepEqual(
    [concurrentA.ball.seq, concurrentB.ball.seq].sort((a, b) => a - b),
    [seqBase + 1, seqBase + 2],
  )
  pass('Concurrency: parallel deliveries get consecutive unique seq values')

  const historical = await prisma.match.findUniqueOrThrow({
    where: { id: HISTORICAL_MATCH_ID },
    include: { innings: { orderBy: { inningsNumber: 'asc' } } },
  })
  let historyError = null
  try {
    await recordBall({
      matchId: HISTORICAL_MATCH_ID,
      inningsId: historical.innings[1].id,
      batterName: 'Archive Batter',
      bowlerName: 'Archive Bowler',
      runsOffBat: 1,
    })
  } catch (error) {
    historyError = error
  }
  assert.ok(historyError instanceof ScoringError)
  assert.equal(historyError.code, 'HISTORICAL_MATCH_READ_ONLY')
  pass('Historical archive: scoring writes rejected as read-only')
}

async function verifyApiContracts({ fan, live }) {
  const innings2 = live.innings.find((innings) => innings.inningsNumber === 2)

  const latestSnapshot = await prisma.scoreSnapshot.findFirstOrThrow({
    where: { inningsId: innings2.id },
    orderBy: { revision: 'desc' },
  })
  assert.ok(['runs', 'wickets', 'legalBalls', 'runRate', 'target', 'requiredRunRate'].every((key) => key in latestSnapshot))

  const commentary = await prisma.commentary.findMany({
    where: { matchId: LIVE_MATCH_ID },
    orderBy: { seq: 'desc' },
    take: 6,
  })
  assert.ok(commentary.every((row) => row.text && row.overNumber >= 0 && row.ballNumber >= 1))

  const prediction = await prisma.prediction.findFirst({
    where: { matchId: LIVE_MATCH_ID, userId: fan.id, inningsId: innings2.id, overNumber: 18 },
  })
  assert.ok(prediction)
  const voteTally = await prisma.prediction.groupBy({
    by: ['optionId'],
    where: { matchId: LIVE_MATCH_ID, inningsId: innings2.id, overNumber: 18 },
    _count: { _all: true },
  })
  assert.ok(voteTally.length >= 1)

  const chat = await prisma.chatMessage.findMany({
    where: { matchId: LIVE_MATCH_ID, moderationStatus: 'APPROVED', deletedAt: null },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'asc' },
  })
  assert.ok(chat.length >= 2)
  assert.ok(chat.every((row) => row.user.name && row.body))

  const leaderboard = await prisma.prediction.groupBy({
    by: ['userId'],
    where: { pointsAwarded: { not: null } },
    _sum: { pointsAwarded: true },
  })
  assert.ok(leaderboard.some((row) => row.userId === fan.id && row._sum.pointsAwarded >= 50))

  const unread = await prisma.notification.count({ where: { userId: fan.id, readAt: null } })
  assert.ok(unread >= 1)

  pass(
    'API contract: match centre, scorecard, commentary, prediction, chat, leaderboard and notifications are queryable',
    `${commentary.length} commentary rows, ${chat.length} approved chat rows, ${unread} unread notifications`,
  )
}

async function main() {
  const { admin, fan } = await verifySeedAndAuth()
  const { live, historical, allBalls } = await verifyMatchData()
  await verifyConstraints({ fan, admin, live, historical })
  await verifyScoringTransactions({ admin, live })
  await verifyApiContracts({ fan, live })

  console.log(`\n${passed.length} schema verification checks passed.`)
  console.log('The verification adds test deliveries to the demo live match; run `npm run db:seed` to restore pristine demo data.')
}

main()
  .catch((error) => {
    console.error('\nVerification failed:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
