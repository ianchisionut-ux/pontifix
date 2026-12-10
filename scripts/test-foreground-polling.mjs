import assert from 'node:assert/strict'
import test from 'node:test'
import { startForegroundPolling } from '../lib/foreground-polling.ts'

const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

function fakeBrowser() {
  let now = 0
  let visible = true
  let serial = 0
  const timers = new Map()
  const listeners = new Set()
  return {
    environment: {
      isVisible: () => visible,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
      now: () => now,
      setTimer(listener, delay) { const id = ++serial; timers.set(id, { at: now + delay, listener }); return id },
      clearTimer(id) { timers.delete(id) },
    },
    setVisible(value) { visible = value; for (const listener of listeners) listener() },
    goOnline() { for (const listener of listeners) listener('online') },
    async advance(ms) {
      const end = now + ms
      while (true) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0]
        if (!next || next[1].at > end) break
        now = next[1].at
        timers.delete(next[0])
        next[1].listener()
        await flush()
      }
      now = end
      await flush()
    },
    get timerCount() { return timers.size },
  }
}

test('hidden tabs make no requests and refresh immediately on return', async () => {
  const browser = fakeBrowser()
  let calls = 0
  const stop = startForegroundPolling(async () => { calls++ }, { intervalMs: 10_000 }, browser.environment)
  browser.setVisible(false)
  await browser.advance(300_000)
  assert.equal(calls, 0)
  browser.setVisible(true)
  await flush()
  assert.equal(calls, 1)
  await browser.advance(10_000)
  assert.equal(calls, 2)
  stop()
})

test('slow requests never overlap, including repeated focus events', async () => {
  const browser = fakeBrowser()
  let complete
  let calls = 0
  const stop = startForegroundPolling(async () => {
    calls++
    await new Promise(resolve => { complete = resolve })
  }, { intervalMs: 1000 }, browser.environment)
  await browser.advance(1000)
  browser.setVisible(true)
  browser.setVisible(true)
  await browser.advance(10_000)
  assert.equal(calls, 1)
  complete()
  await flush()
  await browser.advance(999)
  assert.equal(calls, 1)
  await browser.advance(1)
  assert.equal(calls, 2)
  stop()
  complete()
})

test('focus and visibility events cannot shorten a recent polling interval', async () => {
  const browser = fakeBrowser()
  let calls = 0
  const stop = startForegroundPolling(async () => { calls++ }, { intervalMs: 1000 }, browser.environment)
  browser.setVisible(true)
  await browser.advance(1000)
  assert.equal(calls, 1)
  for (let i = 0; i < 4; i++) {
    browser.setVisible(false)
    await browser.advance(100)
    browser.setVisible(true)
    browser.setVisible(true)
    await browser.advance(100)
  }
  assert.equal(calls, 1)
  await browser.advance(200)
  assert.equal(calls, 2)
  stop()
})

test('active file transfers can continue while hidden and return to idle cadence', async () => {
  const browser = fakeBrowser()
  let active = true
  let calls = 0
  browser.setVisible(false)
  const stop = startForegroundPolling(async () => { calls++ }, {
    intervalMs: () => active ? 1500 : 15_000,
    pollWhileHidden: () => active,
  }, browser.environment)
  await browser.advance(4500)
  assert.equal(calls, 3)
  active = false
  await browser.advance(1500)
  assert.equal(calls, 3)
  assert.equal(browser.timerCount, 0)
  browser.setVisible(true)
  await flush()
  assert.equal(calls, 4)
  await browser.advance(14_999)
  assert.equal(calls, 4)
  stop()
})

test('cleanup aborts in-flight fetches and removes listeners and timers', async () => {
  const browser = fakeBrowser()
  let signal
  let complete
  const stop = startForegroundPolling(async (currentSignal) => {
    signal = currentSignal
    await new Promise(resolve => { complete = resolve })
  }, { intervalMs: 1000 }, browser.environment)
  await browser.advance(1000)
  stop()
  assert.equal(signal.aborted, true)
  complete()
  await flush()
  browser.setVisible(true)
  assert.equal(browser.timerCount, 0)
})

test('errors back off and a successful request restores the regular interval', async () => {
  const browser = fakeBrowser()
  let calls = 0
  const stop = startForegroundPolling(async () => {
    calls++
    if (calls < 3) throw new Error('offline')
  }, { intervalMs: 1000 }, browser.environment)
  await browser.advance(1000)
  assert.equal(calls, 1)
  await browser.advance(2000)
  assert.equal(calls, 2)
  await browser.advance(4000)
  assert.equal(calls, 3)
  await browser.advance(1000)
  assert.equal(calls, 4)
  stop()
})

test('network recovery retries at most once per normal interval', async () => {
  const browser = fakeBrowser()
  let calls = 0
  const stop = startForegroundPolling(async () => {
    if (++calls === 1) throw new Error('offline')
  }, { intervalMs: 1000 }, browser.environment)
  await browser.advance(1000)
  browser.goOnline()
  browser.goOnline()
  await browser.advance(999)
  assert.equal(calls, 1)
  await browser.advance(1)
  assert.equal(calls, 2)
  stop()
})

test('idle signaling is limited to four requests per minute', async () => {
  const browser = fakeBrowser()
  let calls = 0
  const stop = startForegroundPolling(async () => { calls++ }, { intervalMs: 15_000 }, browser.environment)
  await browser.advance(60_000)
  assert.equal(calls, 4)
  stop()
})
