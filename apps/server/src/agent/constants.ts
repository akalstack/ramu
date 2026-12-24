import type { AgentSessionState } from '@ramu/shared/types'

/** States in which the agent may be changing files. A finished (idle) turn is not writing. */
export const WRITING_STATES: AgentSessionState[] = ['starting', 'running', 'needs-input']

/** The `app_state` key prefix for the person's last Stop of a session, or a resume since. */
export const STOP_MARK = 'queue-stop:'

export interface StopMark {
  at: number
  /** The hold was lifted and no turn has run yet. */
  resumed?: true
  /** A thread lifted it, so the turn waits for room. */
  room?: true
}
