import { createContext, useContext } from 'react'
import { useWorkspace } from './workspace'

/**
 * The thread a tools rail works on and how it closes. Threads use the one on screen and the sidebar's tool; Ramu's chat
 * gives its own, since its page keeps the Ramu section's list beside it.
 */
export const ToolTarget = createContext<{ taskId: string; close: () => void } | null>(null)

/** The thread the tools work on: the rail's own target, else the thread on screen. */
export function useToolTaskId(): string | null {
  const target = useContext(ToolTarget)
  const ws = useWorkspace()
  return target ? target.taskId : ws.ui.activeTaskId
}
