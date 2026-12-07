/**
 * Ends a service when whatever started it is gone. A service started for an end-to-end run or a screenshot
 * (RAMU_E2E_HEADLESS=1) belongs to that run: when the test, its Electron app or the script driving them exits or
 * crashes, the service is orphaned and would otherwise keep its profile, memory and sockets for days. It watches
 * RAMU_EXIT_WITH_PID when a script names the process to follow, else the parent it started under.
 */
export function watchParent(
  onGone: () => void,
  options: {
    env?: NodeJS.ProcessEnv
    ppid?: () => number
    alive?: (pid: number) => boolean
    intervalMs?: number
  } = {},
): (() => void) | null {
  const env = options.env ?? process.env
  if (env.RAMU_E2E_HEADLESS !== '1') return null
  const ppid = options.ppid ?? (() => process.ppid)
  const alive =
    options.alive ??
    ((pid: number) => {
      try {
        process.kill(pid, 0)
        return true
      } catch (error) {
        return (error as NodeJS.ErrnoException).code === 'EPERM'
      }
    })
  const named = Number(env.RAMU_EXIT_WITH_PID)
  const startedUnder = ppid()
  const followed = Number.isInteger(named) && named > 1 ? named : startedUnder
  // Started already orphaned and told nothing to follow: there is no parent to outlive.
  if (followed <= 1) return null
  const timer = setInterval(() => {
    if (!alive(followed) || (followed === startedUnder && ppid() !== startedUnder)) {
      clearInterval(timer)
      onGone()
    }
  }, options.intervalMs ?? 2000)
  timer.unref()
  return () => clearInterval(timer)
}
