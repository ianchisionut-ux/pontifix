export type PollingEnvironment = {
  isVisible: () => boolean
  subscribe: (listener: (reason?: 'online') => void) => () => void
  now: () => number
  setTimer: (listener: () => void, delay: number) => ReturnType<typeof setTimeout>
  clearTimer: (timer: ReturnType<typeof setTimeout>) => void
}

type PollingOptions = {
  intervalMs: number | (() => number)
  initialDelayMs?: number
  pollWhileHidden?: () => boolean
}

function browserEnvironment(): PollingEnvironment {
  return {
    isVisible: () => document.visibilityState === 'visible' && document.hasFocus(),
    subscribe(listener) {
      const onVisibilityChange = () => listener()
      const onOnline = () => listener('online')
      document.addEventListener('visibilitychange', onVisibilityChange)
      window.addEventListener('focus', onVisibilityChange)
      window.addEventListener('blur', onVisibilityChange)
      window.addEventListener('online', onOnline)
      return () => {
        document.removeEventListener('visibilitychange', onVisibilityChange)
        window.removeEventListener('focus', onVisibilityChange)
        window.removeEventListener('blur', onVisibilityChange)
        window.removeEventListener('online', onOnline)
      }
    },
    now: () => performance.now(),
    setTimer: (listener, delay) => setTimeout(listener, delay),
    clearTimer: (timer) => clearTimeout(timer),
  }
}

/** Poll only when useful, scheduling after completion so requests never overlap. */
export function startForegroundPolling(
  task: (signal: AbortSignal) => Promise<void>,
  options: PollingOptions,
  environment: PollingEnvironment = browserEnvironment(),
) {
  let stopped = false
  let running = false
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let controller: AbortController | undefined
  const canPoll = () => environment.isVisible() || Boolean(options.pollWhileHidden?.())
  const interval = () => typeof options.intervalMs === 'function' ? options.intervalMs() : options.intervalMs
  let pollable = canPoll()
  let nextAllowedAt = environment.now()
  let lastCompletedAt = nextAllowedAt

  function clearTimer() {
    if (timer !== undefined) environment.clearTimer(timer)
    timer = undefined
  }

  function schedule(delay: number) {
    clearTimer()
    pollable = canPoll()
    if (!stopped && pollable) timer = environment.setTimer(() => { void run() }, delay)
  }

  async function run() {
    clearTimer()
    pollable = canPoll()
    if (stopped || running || !pollable) return
    running = true
    controller = new AbortController()
    try {
      await task(controller.signal)
      failures = 0
    } catch {
      failures = Math.min(failures + 1, 5)
    } finally {
      running = false
      controller = undefined
      const delay = Math.min(interval() * 2 ** failures, 300_000)
      lastCompletedAt = environment.now()
      nextAllowedAt = lastCompletedAt + delay
      schedule(delay)
    }
  }

  const unsubscribe = environment.subscribe((reason) => {
    const wasPollable = pollable
    pollable = canPoll()
    if (!pollable) clearTimer()
    else if (!running && (!wasPollable || (reason === 'online' && failures > 0))) {
      // Reconnecting can reduce the failure backoff to the usual cadence.
      if (reason === 'online' && failures > 0) nextAllowedAt = Math.min(nextAllowedAt, lastCompletedAt + interval())
      const remaining = nextAllowedAt - environment.now()
      if (remaining > 0) schedule(remaining)
      else void run()
    }
  })
  schedule(options.initialDelayMs ?? interval())

  return () => {
    stopped = true
    clearTimer()
    controller?.abort()
    unsubscribe()
  }
}
