self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await clients.claim()
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    await Promise.all(windows.map(async (client) => {
      const path = new URL(client.url).pathname
      if (/^\/sonerie(?:\/|$)/.test(path)) await client.navigate('/sonerie-removed.html').catch(() => undefined)
    }))
  })())
})
self.addEventListener('fetch', () => {})
