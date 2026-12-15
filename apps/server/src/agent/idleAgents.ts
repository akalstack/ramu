import type { AgentSessionInfo } from '@ramu/shared/types'

/** What stopping idle agents did: the threads whose agent stopped, and those where stopping failed, with why. */
export interface IdleStop {
  stopped: string[]
  failed: { taskId: string; why: string }[]
}

export interface IdleStopDeps {
  sessions(): AgentSessionInfo[]
  /** The session's goal carries on, or something waits to go to it: stopping would pause or hold that. */
  keeps(session: AgentSessionInfo): boolean
  stop(sessionId: string): Promise<void>
}

/**
 * Stops the agents of these threads where they rest with nothing waiting on them. A provider's own helpers are listed
 * beside the sessions but run inside their parent's process, so there is nothing of theirs to stop. One agent that
 * cannot be stopped never keeps the others running: each failure is logged and returned.
 */
export async function stopRestingAgents(deps: IdleStopDeps, taskIds: readonly string[]): Promise<IdleStop> {
  const stopped = new Set<string>()
  const failed: IdleStop['failed'] = []
  for (const session of deps.sessions()) {
    if (session.nativeTask || !taskIds.includes(session.taskId) || session.state !== 'idle') continue
    try {
      if (deps.keeps(session)) continue
      await deps.stop(session.id)
      stopped.add(session.taskId)
    } catch (error) {
      console.error(`Stopping the idle agent ${session.id}:`, error)
      failed.push({ taskId: session.taskId, why: error instanceof Error ? error.message : String(error) })
    }
  }
  return { stopped: [...stopped], failed }
}
