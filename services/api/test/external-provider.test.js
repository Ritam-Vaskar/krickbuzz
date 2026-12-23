import './setup-env.js'
import assert from 'node:assert/strict'
import test from 'node:test'
import { createCricketProviderClient } from '../src/services/cricket-provider.service.js'
import { createExternalSyncService } from '../src/services/external-sync.service.js'

test('cricket provider client normalizes CricAPI matches and ball-by-ball deliveries', async () => {
  const client = createCricketProviderClient({
    provider: 'cricapi',
    baseUrl: 'https://api.cricapi.com/v1',
    apiKey: 'test-key',
    fetchFn: async (url) => {
      if (url.includes('/currentMatches')) {
        return {
          ok: true,
          json: async () => ({
            data: [{
              id: 'match-99',
              name: 'India vs Australia',
              matchType: 't20',
              status: 'Live',
              matchStarted: true,
              matchEnded: false,
              venue: 'Wankhede Stadium',
              teamInfo: [
                { name: 'India', shortname: 'IND' },
                { name: 'Australia', shortname: 'AUS' },
              ],
            }],
          }),
        }
      }
      return {
        ok: true,
        json: async () => ({
          data: {
            bbb: [{
              id: 'b-1',
              inning: 1,
              over: 0,
              ball: 1,
              batsman: { name: 'Rohit Sharma' },
              bowler: { name: 'Mitchell Starc' },
              runs: 4,
              extras: 0,
              isWicket: false,
            }],
          },
        }),
      }
    },
    log: { debug() {}, warn() {}, info() {} },
  })

  assert.equal(client.isConfigured(), true)
  const matches = await client.fetchMatches()
  assert.equal(matches.length, 1)
  assert.equal(matches[0].externalId, 'match-99')
  assert.equal(matches[0].status, 'LIVE')
  assert.equal(matches[0].homeTeam.code, 'IND')

  const balls = await client.fetchMatchDeliveries('match-99')
  assert.equal(balls.length, 1)
  assert.equal(balls[0].externalBallId, 'b-1')
  assert.equal(balls[0].runsOffBat, 4)
  assert.equal(balls[0].batterName, 'Rohit Sharma')
})

test('external sync service skips when disabled and protects non-external matches', async () => {
  const disabled = createExternalSyncService({
    providerClient: createCricketProviderClient({ provider: 'disabled' }),
    db: {},
    log: { info() {}, warn() {} },
  })
  const disabledSync = await disabled.syncFixtures()
  assert.equal(disabledSync.skipped, true)

  const createdMatches = []
  const db = {
    $transaction: async (cb) =>
      cb({
        team: {
          findFirst: async ({ where }) => {
            const code = where?.OR?.[0]?.code ?? 'T'
            return { id: `team-${code}` }
          },
        },
        match: {
          findFirst: async ({ where }) =>
            where.OR[0].externalId === 'sim-1'
              ? { id: 'sim-1', source: 'SIMULATOR', status: 'LIVE' }
              : null,
          create: async ({ data }) => {
            createdMatches.push(data)
            return { id: 'ext-match-1', ...data }
          },
        },
        innings: {
          count: async () => 0,
          create: async () => ({ id: 'inn-1' }),
        },
      }),
  }

  const sync = createExternalSyncService({
    db,
    providerClient: {
      isConfigured: () => true,
      fetchMatches: async () => [
        {
          externalId: 'sim-1',
          title: 'Should Not Overwrite Simulator',
          format: 'T20',
          oversPerInnings: 20,
          status: 'LIVE',
          startAt: new Date(),
          homeTeam: { name: 'Team A', shortName: 'TA', code: 'TA' },
          awayTeam: { name: 'Team B', shortName: 'TB', code: 'TB' },
        },
        {
          externalId: 'real-2',
          title: 'Real Match',
          format: 'T20',
          oversPerInnings: 20,
          status: 'LIVE',
          startAt: new Date(),
          homeTeam: { name: 'Team A', shortName: 'TA', code: 'TA' },
          awayTeam: { name: 'Team B', shortName: 'TB', code: 'TB' },
        },
      ],
    },
    log: { info() {}, warn() {} },
  })

  const res = await sync.syncFixtures()
  assert.equal(res.synced, 1)
  assert.equal(createdMatches.length, 1)
  assert.equal(createdMatches[0].source, 'EXTERNAL_PROVIDER')
})

test('external sync service polls live external matches and records balls idempotently', async () => {
  const recorded = []
  const seenEvents = new Set()
  const service = createExternalSyncService({
    db: {
      match: {
        findMany: async () => [
          {
            id: 'm-ext-1',
            externalId: 'ext-99',
            innings: [{ id: 'inn-1', inningsNumber: 1 }],
          },
        ],
      },
    },
    providerClient: {
      isConfigured: () => true,
      fetchMatchDeliveries: async () => [
        {
          externalBallId: 'ball-101',
          inningsNumber: 1,
          batterName: 'Batter One',
          bowlerName: 'Bowler One',
          nonStrikerName: 'Batter Two',
          runsOffBat: 6,
          extras: 0,
          extraType: null,
          isWicket: false,
          deliveredAt: '2026-12-22T15:00:00.000Z',
        },
      ],
    },
    recordBall: async (input) => {
      if (seenEvents.has(input.eventId)) return { idempotent: true }
      seenEvents.add(input.eventId)
      recorded.push(input)
      return { idempotent: false }
    },
    log: { info() {}, warn() {} },
  })

  const first = await service.pollLiveMatches()
  const second = await service.pollLiveMatches()

  assert.equal(first.recordedBalls, 1)
  assert.equal(second.recordedBalls, 0)
  assert.equal(recorded[0].source, 'EXTERNAL_PROVIDER')
  assert.equal(recorded[0].eventId, 'provider:ext-99:ball-101')
})
