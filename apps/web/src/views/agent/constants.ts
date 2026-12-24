import type { AgentSessionState } from '@ramu/shared/types'

/** Session states in which the agent can take messages. */
export const LIVE: AgentSessionState[] = ['starting', 'running', 'needs-input', 'idle']
/** How close to the bottom the reader counts as following the latest output. */
export const NEAR_BOTTOM_PX = 80

/** Turns drawn at a time; a chat can have hundreds. */
export const TURN_PAGE = 20
