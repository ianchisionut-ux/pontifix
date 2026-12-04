const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const net = require('node:net')

async function main() {
  const root = path.resolve(__dirname, '..')
  const appPaths = JSON.parse(fs.readFileSync(path.join(root, '.next/server/app-paths-manifest.json'), 'utf8'))
  assert.ok(!Object.keys(appPaths).some(route => route.startsWith('/api/internal-chat') || route.startsWith('/chat/') || route.startsWith('/dashboard/chat-intern')))
  assert.ok(!Object.keys(appPaths).some(route => route.startsWith('/api/sonerie') || route.startsWith('/sonerie/')), 'No Sonerie functions in build')
  const listener = net.createServer()
  await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve))
  const port = listener.address().port
  await new Promise(resolve => listener.close(resolve))
  const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd: root,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', AUTH_SECRET: 'local-chat-removal-verification-only', DATABASE_URL: 'postgresql://validation:validation@127.0.0.1:1/validation?connect_timeout=1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  server.stdout.on('data', data => { output = (output + data).slice(-2000) })
  server.stderr.on('data', data => { output = (output + data).slice(-2000) })
  const origin = `http://127.0.0.1:${port}`
  try {
    let ready = false
    for (let attempt = 0; attempt < 60; attempt++) {
      try { if ((await fetch(`${origin}/chat-removed.html`)).ok) { ready = true; break } } catch {}
      if (server.exitCode !== null) throw new Error(`Local server exited: ${output}`)
      await new Promise(resolve => setTimeout(resolve, 300))
    }
    assert.ok(ready, `Local server did not start: ${output}`)
    for (const route of ['/api/internal-chat', '/api/internal-chat/signals', '/api/internal-chat/notifications?since=2026-01-01', '/api/internal-chat/profile', '/api/internal-chat/push', '/api/internal-chat/legacy-id']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 200, route)
      assert.equal(response.headers.get('set-cookie'), null, route)
      const result = await response.json()
      assert.equal(result.disabled, true, route)
      assert.equal(result.unreadCount, 0, route)
      assert.deepEqual(result.messages, [], route)
      assert.deepEqual(result.signals, [], route)
    }
    for (const route of ['/chat', '/chat/login', '/chat/manifest.webmanifest', '/dashboard/chat-intern']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 200, route)
      const html = await response.text()
      assert.ok(html.includes('Chatul intern a fost închis.'), route)
      assert.ok(!html.includes('/_next/static/'), route)
    }
    for (const route of ['/chat-sw.js', '/internal-chat-sw.js']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 200, route)
      assert.ok((await response.text()).includes('self.registration.unregister()'), route)
    }
    for (const route of ['/api/sonerie', '/api/sonerie/session', '/api/sonerie/push', '/api/sonerie/ack', '/api/sonerie/delivery', '/api/sonerie/legacy-device']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 200, route)
      assert.equal(response.headers.get('set-cookie'), null, route)
      const result = await response.json()
      assert.equal(result.disabled, true, route)
      assert.equal(result.role, null, route)
      assert.equal(result.call, null, route)
      assert.equal(result.available, false, route)
    }
    for (const route of ['/sonerie', '/sonerie/acces/retired-code', '/sonerie/manifest.webmanifest']) {
      const response = await fetch(origin + route)
      assert.equal(response.status, 200, route)
      const html = await response.text()
      assert.ok(html.includes('Soneria a fost închisă.'), route)
      assert.ok(!html.includes('/_next/static/'), route)
    }
    const retiredWorker = await fetch(`${origin}/sonerie-sw.js`)
    assert.equal(retiredWorker.status, 200)
    assert.ok((await retiredWorker.text()).includes('self.registration.unregister()'))
    for (const method of ['POST', 'PATCH']) {
      const response = await fetch(`${origin}/api/sonerie`, { method, headers: { 'Content-Type': 'application/json' }, body: '{}' })
      assert.equal(response.status, 405, `Retired Sonerie API rejects ${method}`)
    }
    const write = await fetch(`${origin}/api/internal-chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(write.status, 405, 'Retired API must reject message writes')
    assert.equal((await fetch(`${origin}/`)).status, 200, 'Public home page')
    assert.equal((await fetch(`${origin}/api/sms/config`)).status, 401, 'SMS API still requires authentication')
    console.log('PASS: no chat or Sonerie functions in build; legacy APIs and pages are static; old workers retire; writes rejected; public home and protected SMS remain available.')
  } finally {
    server.kill()
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1 })
