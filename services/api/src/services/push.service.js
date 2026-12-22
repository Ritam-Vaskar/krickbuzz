import { createRequire } from 'node:module'
import { env } from '../config/env.js'
import { prisma } from '../lib/prisma.js'
import { logger } from '../lib/logger.js'
import { ApiError } from '../utils/ApiError.js'

const require = createRequire(import.meta.url)
const webPush = require('web-push')
const DEFAULT_PREFERENCES = Object.freeze({ wickets: true, matchEvents: true })
const GONE_STATUSES = new Set([404, 410])

function isAllowedEndpoint(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false

  const host = url.hostname.toLowerCase()
  return (
    host === 'fcm.googleapis.com' ||
    host.endsWith('.fcm.googleapis.com') ||
    host === 'push.services.mozilla.com' ||
    host.endsWith('.push.services.mozilla.com') ||
    host === 'web.push.apple.com' ||
    host.endsWith('.push.apple.com')
  )
}

function isUniqueConstraintError(error) {
  return error?.code === 'P2002'
}

export function createPushService({
  prismaClient = prisma,
  pushClient = webPush,
  config = env.push,
  log = logger,
} = {}) {
  const configured = Boolean(config?.publicKey && config?.privateKey)

  if (configured) {
    pushClient.setVapidDetails(config.subject, config.publicKey, config.privateKey)
  }

  function requireConfigured() {
    if (!configured) {
      throw new ApiError('Push notifications are not configured.', {
        status: 503,
        code: 'PUSH_NOT_CONFIGURED',
      })
    }
  }

  async function getPreferences(userId) {
    const [preference, subscriptionCount] = await Promise.all([
      prismaClient.notificationPreference.findUnique({ where: { userId } }),
      prismaClient.pushSubscription.count({ where: { userId } }),
    ])
    return {
      enabled: subscriptionCount > 0,
      preferences: preference
        ? { wickets: preference.wickets, matchEvents: preference.matchEvents }
        : { ...DEFAULT_PREFERENCES },
    }
  }

  async function updatePreferences(userId, preferences) {
    const preference = await prismaClient.notificationPreference.upsert({
      where: { userId },
      create: { userId, ...preferences },
      update: preferences,
    })
    return { wickets: preference.wickets, matchEvents: preference.matchEvents }
  }

  async function saveSubscription(userId, subscription) {
    requireConfigured()
    if (!isAllowedEndpoint(subscription.endpoint)) {
      throw new ApiError('Push subscription endpoint is not supported.', {
        status: 400,
        code: 'INVALID_PUSH_SUBSCRIPTION',
      })
    }

    const current = await prismaClient.pushSubscription.findUnique({
      where: { endpoint: subscription.endpoint },
      select: { id: true, userId: true },
    })
    if (current && current.userId !== userId) {
      throw new ApiError('This push subscription belongs to another account.', {
        status: 409,
        code: 'PUSH_SUBSCRIPTION_IN_USE',
      })
    }

    const data = {
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth,
      expirationTime: subscription.expirationTime
        ? new Date(subscription.expirationTime)
        : null,
    }

    if (current) {
      await prismaClient.pushSubscription.update({ where: { id: current.id }, data })
    } else {
      try {
        await prismaClient.pushSubscription.create({ data })
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error
        const raced = await prismaClient.pushSubscription.findUnique({
          where: { endpoint: subscription.endpoint },
          select: { id: true, userId: true },
        })
        if (!raced || raced.userId !== userId) {
          throw new ApiError('This push subscription belongs to another account.', {
            status: 409,
            code: 'PUSH_SUBSCRIPTION_IN_USE',
          })
        }
        await prismaClient.pushSubscription.update({ where: { id: raced.id }, data })
      }
    }

    return { saved: true }
  }

  async function removeSubscription(userId, endpoint) {
    const result = await prismaClient.pushSubscription.deleteMany({
      where: { userId, endpoint },
    })
    return { removed: result.count > 0 }
  }

  async function dispatchEvent(event) {
    const data = event?.data ?? {}
    const eventType = data.eventType
    const wicket = eventType === 'wicket'
    const supported = new Set(['wicket', 'match_started', 'innings_started', 'innings_completed', 'match_result'])
    if (!supported.has(eventType) || typeof data.matchId !== 'string') return
    if (!configured) {
      log.warn('push notification event skipped because VAPID is not configured', { eventType })
      return
    }

    const subscriptions = await prismaClient.pushSubscription.findMany({
      select: { id: true, userId: true, endpoint: true, p256dh: true, auth: true },
    })
    if (subscriptions.length === 0) return

    const userIds = [...new Set(subscriptions.map((subscription) => subscription.userId))]
    const preferences = await prismaClient.notificationPreference.findMany({
      where: { userId: { in: userIds } },
      select: { userId: true, wickets: true, matchEvents: true },
    })
    const preferenceByUser = new Map(preferences.map((item) => [item.userId, item]))

    const message = wicket
      ? {
          title: 'Wicket',
          body:
            typeof data.batterName === 'string'
              ? `${data.batterName.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 80)} is out.`
              : 'A wicket has fallen.',
        }
      : {
          title: 'Match update',
          body:
            eventType === 'match_started'
              ? 'The match has started.'
              : eventType === 'innings_started'
                ? 'The next innings has started.'
              : eventType === 'innings_completed'
                ? 'The innings has ended.'
                : 'The match is complete.',
        }

    const payload = JSON.stringify({
      ...message,
      tag: `${data.matchId}:${eventType}:${data.seq ?? 'event'}`,
      data: { url: `/match/${encodeURIComponent(data.matchId)}` },
    })

    await Promise.all(
      subscriptions.map(async (subscription) => {
        const preference = preferenceByUser.get(subscription.userId)
        const enabled = wicket
          ? preference?.wickets !== false
          : preference?.matchEvents !== false
        if (!enabled) return

        try {
          await pushClient.sendNotification(
            {
              endpoint: subscription.endpoint,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            payload,
            { TTL: 300 },
          )
        } catch (error) {
          const statusCode = Number(error?.statusCode)
          if (GONE_STATUSES.has(statusCode)) {
            await prismaClient.pushSubscription.deleteMany({ where: { id: subscription.id } })
            return
          }
          log.warn('push notification delivery failed', {
            eventType,
            statusCode: Number.isFinite(statusCode) ? statusCode : null,
            errorName: error?.name ?? 'Error',
          })
        }
      }),
    )
  }

  return {
    getPublicKey: () => (configured ? config.publicKey : null),
    getPreferences,
    updatePreferences,
    saveSubscription,
    removeSubscription,
    dispatchEvent,
  }
}

export const pushService = createPushService()
