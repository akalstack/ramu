import { createContext } from 'react'
import type { AgentProvider, AgentTask } from '@ramu/shared/types'

/** The thread's sub-agents, so a report that comes back by name can show who sent it. */
export const ThreadAgents = createContext<readonly AgentTask[]>([])

/**
 * The provider the thread's own agent runs on. Every helper icon shows its own `provider` first, then this one; older
 * helpers recorded before Ramu stamped one carry none.
 */
export const ThreadProvider = createContext<AgentProvider | undefined>(undefined)
