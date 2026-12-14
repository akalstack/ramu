// `ramu start`, `ramu stop` and `ramu restart`: they reach the running service whichever release started it and
// wherever its socket is, and the app's own command brings up the app's bundled service after a restart.
import type { RunningService } from '../background/runningService'

export interface ControlDeps {
  find: () => Promise<RunningService | null>
  stop: (service: RunningService, action: 'stop' | 'restart') => Promise<unknown>
  /** Starts the bundled service on `socketPath`; null when this command is not the app's and has nothing to start. */
  start: ((socketPath: string) => void) | null
  /** The version a service answering on `socketPath` runs, or null while none answers. */
  answering: (socketPath: string) => Promise<{ version: string | null } | null>
  /** Where a service started here listens when no running one names its socket. */
  defaultSocket: string
  say: (line: string) => void
  sleep: (ms: number) => Promise<unknown>
  now: () => number
  notRunning: string
}

export class ControlFailure extends Error {}

const describe = (version: string | null) => version ?? 'unknown version'
const restarted = (from: string | null, to: string | null) =>
  from && to && from !== to ? `restarted  ${from} -> ${to}` : `restarted  ${describe(to)}`

async function waitForAnswer(
  deps: Pick<ControlDeps, 'answering' | 'sleep' | 'now'>,
  socketPath: string,
  timeoutMs: number,
) {
  const deadline = deps.now() + timeoutMs
  for (;;) {
    const answer = await deps.answering(socketPath)
    if (answer || deps.now() > deadline) return answer
    await deps.sleep(250)
  }
}

/** Runs `stop` or `restart`, saying what happened; throws a `ControlFailure` with the reason when it could not. */
export async function controlService(
  action: 'stop' | 'restart',
  deps: ControlDeps,
  timeouts = { start: 120_000, comeBack: 15_000 },
): Promise<void> {
  const running = await deps.find()
  if (!running && (action === 'stop' || !deps.start)) throw new ControlFailure(deps.notRunning)
  const socketPath = running?.socketPath ?? deps.defaultSocket
  if (running) {
    deps.say(action === 'stop' ? 'stopping' : `restarting  ${describe(running.version)}`)
    await deps.stop(running, action)
    if (action === 'stop') return deps.say('stopped')
  }
  if (deps.start) {
    // The open app may bring it back first; a second copy started here then exits and leaves that one running.
    if (!(await deps.answering(socketPath))) deps.start(socketPath)
    const now = await waitForAnswer(deps, socketPath, timeouts.start)
    if (!now) throw new ControlFailure('The bundled Ramu service did not start. See background.log in the profile.')
    if (!running) return deps.say(`started  ${describe(now.version)}`)
    return deps.say(restarted(running.version, now.version))
  }
  // A command installed apart from the app starts nothing itself: the open app, or the service manager, does.
  const now = await waitForAnswer(deps, socketPath, timeouts.comeBack)
  if (!now) throw new ControlFailure('Stopped. Nothing started it again: run ramu start.')
  deps.say(restarted(running?.version ?? null, now.version))
}

export interface StartDeps extends Pick<ControlDeps, 'find' | 'answering' | 'defaultSocket' | 'say' | 'sleep' | 'now'> {
  /** Starts the service in the background on `socketPath`, returning once it is on its way. */
  start: (socketPath: string) => void
  /** Where the service writes why it could not start. */
  log: string
}

/**
 * Runs `start`: brings the service up in the background and returns once it answers. One that already runs is left as
 * it is, and that is said. Throws a `ControlFailure` when it did not come up.
 */
export async function startService(deps: StartDeps, timeoutMs = 120_000): Promise<void> {
  const running = await deps.find()
  if (running)
    return deps.say(
      `already running  ${describe(running.version)}${running.answers ? '' : '  (not answering this command; ramu restart moves it to this version)'}`,
    )
  deps.start(deps.defaultSocket)
  const now = await waitForAnswer(deps, deps.defaultSocket, timeoutMs)
  if (!now) throw new ControlFailure(`Ramu did not start. See ${deps.log}.`)
  deps.say(`started  ${describe(now.version)}`)
}
