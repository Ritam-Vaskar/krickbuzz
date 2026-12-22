import { apiRequest } from './http'

const ENDPOINT = '/notifications/push'

function decodeApplicationServerKey(value) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4)
  const base64 = `${value.replace(/-/g, '+').replace(/_/g, '/')}${padding}`
  return Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0))
}

export async function getPushPreferences() {
  return apiRequest(`${ENDPOINT}/preferences`)
}

export async function updatePushPreferences(preferences) {
  return apiRequest(`${ENDPOINT}/preferences`, { method: 'PUT', body: preferences })
}

export async function getPushVapidPublicKey() {
  const result = await apiRequest(`${ENDPOINT}/vapid-public-key`, {
    auth: false,
    retryAuth: false,
  })
  return result?.publicKey ?? null
}

export async function enablePushNotifications(publicKey) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Push notifications are not supported by this browser.')
  }

  if (!publicKey) {
    throw new Error('Push notifications are not available right now.')
  }

  // Keep the permission request directly within the explicit user gesture.
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error(permission === 'denied'
      ? 'Notifications are blocked in your browser settings.'
      : 'Notification permission was not granted.')
  }

  await (
    (await navigator.serviceWorker.getRegistration()) ??
    (await navigator.serviceWorker.register('/sw.js', { scope: '/' }))
  )
  const registration = await navigator.serviceWorker.ready
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(publicKey),
    }))

  await apiRequest(`${ENDPOINT}/subscriptions`, {
    method: 'POST',
    body: subscription.toJSON(),
  })
  return true
}

export async function disablePushNotifications() {
  if (!('serviceWorker' in navigator)) return false
  const registration = await navigator.serviceWorker.getRegistration()
  const subscription = await registration?.pushManager.getSubscription()
  if (!subscription) return false

  await apiRequest(`${ENDPOINT}/subscriptions`, {
    method: 'DELETE',
    body: { endpoint: subscription.endpoint },
  })
  await subscription.unsubscribe()
  return true
}
