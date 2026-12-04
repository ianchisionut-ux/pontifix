export type PollingEnvironment = {
  isVisible: () => boolean
  subscribe: (listener: () => void) => () => void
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
    isVisible: () => document.visibilityState === 'visible'
      // Older desktop builds disable Chromium background throttling, which can
      // leave visibilityState "visible" even when their window is minimized.
      && (!(window as Window & { elmontDesktop?: boolean }).elmontDesktop || document.hasFocus()),
    subscribe(listener) {
      document.addEventListener('visibilitychange', listener)
      window.addEventListener('focus', listener)
      window.addEventListener('blur', listener)
      window.addEventListener('online', listener)
      return () => {
        document.removeEventListener('visibilitychange', listener)
        window.removeEventListener('focus', listener)
        window.removeEventListener('blur', listener)
        window.removeEventListener('online', listener)
      }
    },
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

  function clearTimer() {
    if (timer !== undefined) environment.clearTimer(timer)
    timer = undefined
  }

  function schedule(delay: number) {
    clearTimer()
    if (!stopped && canPoll()) timer = environment.setTimer(() => { void run() }, delay)
  }

  async function run() {
    clearTimer()
    if (stopped || running || !canPoll()) return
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
      schedule(Math.min(interval() * 2 ** failures, 300_000))
    }
  }

  const unsubscribe = environment.subscribe(() => {
    if (!canPoll()) clearTimer()
    else if (!running) void run()
  })
  schedule(options.initialDelayMs ?? interval())

  return () => {
    stopped = true
    clearTimer()
    controller?.abort()
    unsubscribe()
  }
}
