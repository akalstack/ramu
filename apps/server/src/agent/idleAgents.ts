import { requestOutcomes } from '@ramu/shared/chat/questions'
import type { AgentEvent, AgentSessionInfo } from '@ramu/shared/types'

/**
 * An agent that has rested this long has its process closed, whatever the host has free: each holds a few hundred
 * megabytes, its thread's next message starts it again on the same conversation in seconds, and most conversations
 * that go on do so within a few minutes.
 */
export const CLOSE_RESTED_MS = 5 * 60_000

/** A question, approval or secret still waiting for the person, even one the agent did not stop for. */
export function hasOpenRequest(events: AgentEvent[]): boolean {
  const outcomes = requestOutcomes(events)
  return events.some(
    (event) =>
      (event.kind === 'question' ||
        event.kind === 'permission-request' ||
        event.kind === 'elicitation' ||
        event.kind === 'secret-request') &&
      !outcomes.has(event.requestId),
  )
}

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
