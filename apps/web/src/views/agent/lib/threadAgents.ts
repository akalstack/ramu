import { createContext } from 'react'
import type { AgentProvider, AgentTask } from '@ramu/shared/types'

/** The thread's sub-agents, so a report that comes back by name can show who sent it. */
export const ThreadAgents = createContext<readonly AgentTask[]>([])

/**
 * The provider the thread's own agent runs on. A native helper runs inside that agent and carries no provider of its
 * own (a helper's `provider` is set only when Ramu ran it elsewhere), so it shows this one's logo.
 */
export const ThreadProvider = createContext<AgentProvider | undefined>(undefined)
