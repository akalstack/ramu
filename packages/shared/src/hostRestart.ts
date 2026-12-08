// Restarting another host's service from a phone or computer: what the confirmation names, and watching the host come
// back. The host brings its own service back; the asking device only asks and waits for a new process to answer.
import type { AgentSessionInfo, BackgroundStatus } from './types'

/** The titles of the threads whose agents are working now, which a restart stops; their sub-agents go with them. */
export const workingThreadTitles = (
  sessions: Pick<AgentSessionInfo, 'state' | 'title' | 'parentId'>[],
  untitled: string,
): string[] =>
  sessions
    .filter((session) => !session.parentId && (session.state === 'running' || session.state === 'starting'))
    .map((session) => session.title.trim() || untitled)

export interface RestartWatch<S extends Pick<BackgroundStatus, 'pid'>> {
  /** The host's status; rejects while it is away. */
  status(): Promise<S>
  /** Asks the host to restart its service. */
  restart(): Promise<unknown>
  wait?: (ms: number) => Promise<void>
  tries?: number
  pauseMs?: number
}

/** Restarts the service and resolves with the first status from a new process; throws once it stays away too long. */
export async function restartAndWait<S extends Pick<BackgroundStatus, 'pid'>>(
  watch: RestartWatch<S>,
  timeoutMessage: string,
): Promise<S> {
  const wait = watch.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const before = await watch.status().catch(() => null)
  await watch.restart()
  for (let tries = 0; tries < (watch.tries ?? 45); tries++) {
    await wait(watch.pauseMs ?? 2000)
    const next = await watch.status().catch(() => null)
    if (next && next.pid !== before?.pid) return next
  }
  throw new Error(timeoutMessage)
}
