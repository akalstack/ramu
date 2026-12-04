import type { AgentSessionState } from '@ramu/shared/types'

/** States in which the agent may be changing files. A finished (idle) turn is not writing. */
export const WRITING_STATES: AgentSessionState[] = ['starting', 'running', 'needs-input']
