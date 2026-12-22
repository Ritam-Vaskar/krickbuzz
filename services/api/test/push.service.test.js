import './setup-env.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPushService } from '../src/services/push.service.js'

function makePushClient({ onSend = async () => {} } = {}) {
  const sent = []
  return {
    sent,
    setVapidDetails() {},
    async sendNotification(subscription, payload, options) {
      sent.push({ subscription, payload: JSON.parse(payload), options })
      await onSend(subscription)
    },
  }
}

test('push subscriptions reject endpoints outside supported push services', async () => {
  const service = createPushService({
    config: { publicKey: 'public', privateKey: 'private', subject: 'mailto:test@example.com' },
    pushClient: makePushClient(),
    prismaClient: { pushSubscription: { findUnique: async () => null } },
  })

  await assert.rejects(
    service.saveSubscription('user-1', {
      endpoint: 'https://example.com/collect',
      keys: { p256dh: 'public-key', auth: 'auth-key' },
    }),
    (error) => error.code === 'INVALID_PUSH_SUBSCRIPTION',
  )
})

test('push delivery respects user preferences and uses the match route', async () => {
  const pushClient = makePushClient()
  const service = createPushService({
    config: { publicKey: 'public', privateKey: 'private', subject: 'mailto:test@example.com' },
    pushClient,
    prismaClient: {
      pushSubscription: {
        findMany: async () => [
          { id: 'sub-1', userId: 'user-1', endpoint: 'https://fcm.googleapis.com/1', p256dh: 'key', auth: 'auth' },
          { id: 'sub-2', userId: 'user-2', endpoint: 'https://fcm.googleapis.com/2', p256dh: 'key', auth: 'auth' },
        ],
      },
      notificationPreference: {
        findMany: async () => [{ userId: 'user-2', wickets: false, matchEvents: true }],
      },
    },
  })

  await service.dispatchEvent({
    data: { eventType: 'wicket', matchId: 'match-1', seq: 12, batterName: 'Player A' },
  })

  assert.equal(pushClient.sent.length, 1)
  assert.equal(pushClient.sent[0].payload.body, 'Player A is out.')
  assert.equal(pushClient.sent[0].payload.data.url, '/match/match-1')
  assert.equal(pushClient.sent[0].options.TTL, 300)
})

test('push worker acknowledges queued events when VAPID is not configured', async () => {
  const warnings = []
  const service = createPushService({
    config: { publicKey: null, privateKey: null, subject: 'mailto:test@example.com' },
    pushClient: makePushClient(),
    log: { warn: (...values) => warnings.push(values) },
  })

  await service.dispatchEvent({
    data: { eventType: 'match_started', matchId: 'match-1' },
  })
  assert.equal(warnings.length, 1)
})
