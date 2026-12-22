const STATIC_CACHE = 'krikbuzz-static-v1'
const STATIC_PREFIX = 'krikbuzz-static-'
const STATIC_FILES = [
  '/offline.html',
  '/offline.js',
  '/manifest.webmanifest',
  '/icon.svg',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_FILES)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(STATIC_PREFIX) && name !== STATIC_CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offlinePage = await caches.match('/offline.html')
        return offlinePage || Response.error()
      }),
    )
    return
  }

  const isStaticAsset =
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icons/') ||
    url.pathname === '/icon.svg' ||
    url.pathname === '/manifest.webmanifest'
  if (!isStaticAsset) return

  event.respondWith(
    caches.match(request).then((cached) => {
      const update = fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          return caches.open(STATIC_CACHE).then((cache) => {
            cache.put(request, response.clone())
            return response
          })
        }
        return response
      })
      return cached || update
    }),
  )
})

self.addEventListener('push', (event) => {
  let payload = {}
  try {
    payload = event.data?.json() ?? {}
  } catch {
    payload = {}
  }

  const title = typeof payload.title === 'string' ? payload.title : 'Krikbuzz Live'
  const body = typeof payload.body === 'string' ? payload.body : 'There is a match update.'
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag: typeof payload.tag === 'string' ? payload.tag : undefined,
      data: payload.data && typeof payload.data === 'object' ? payload.data : {},
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const requestedPath = event.notification.data?.url
  let targetUrl = new URL('/', self.location.origin)
  if (typeof requestedPath === 'string' && requestedPath.startsWith('/')) {
    const candidate = new URL(requestedPath, self.location.origin)
    if (candidate.origin === self.location.origin) targetUrl = candidate
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      const existing = windows.find((client) => new URL(client.url).origin === self.location.origin)
      if (existing) {
        if ('navigate' in existing && existing.url !== targetUrl.href) {
          await existing.navigate(targetUrl.href)
        }
        return existing.focus()
      }
      return self.clients.openWindow(targetUrl.href)
    }),
  )
})
