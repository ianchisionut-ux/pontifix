self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const windows = await clients.matchAll({ type: 'window', includeUncontrolled: true })
    await Promise.all(windows.map(async (client) => {
      const path = new URL(client.url).pathname
      const target = /^\/sonerie(?:\/|$)/.test(path) ? '/sonerie-removed.html'
        : /^\/(?:chat|dashboard\/chat-intern)(?:\/|$)/.test(path) ? '/chat-removed.html' : null
      if (target) await client.navigate(target).catch(() => undefined)
    }))
    await self.registration.unregister()
  })())
})
