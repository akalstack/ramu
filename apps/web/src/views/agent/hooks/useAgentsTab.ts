import { useEffect, useRef, type RefObject } from 'react'
import type { BackgroundCommand } from '@ramu/shared/chat/backgroundCommands'
import { useHostRuntime, useRowStoreReader } from '../../../workspace/workspace'
import { openAgentsTab, openCommandTab, toggleAgentsTab } from '../../../chat/agentTabs'
import { conversationInUse } from '../../../lib/conversationInUse'
import { useHandler } from '../../../lib/steadyProps'

/**
 * The chat's Agents and background command output live in tabs of the workspace panel beside it. This answers opening
 * an agent, opening a command's output, `ramu:chat-panel` (`agents`), and `ramu:open-helper` for the chat on screen.
 */
export function useAgentsTab({
  taskId,
  sessionId,
  root,
}: {
  taskId: string
  sessionId: string
  root: RefObject<HTMLDivElement | null>
}) {
  const store = useRowStoreReader()
  const runtime = useHostRuntime()
  const open = useHandler((agentId: string | null, options?: { newTab?: boolean; fromAgent?: string }) => {
    const ws = store()
    if (ws && taskId) openAgentsTab(ws, taskId, sessionId, agentId, options)
  })
  const openInNewTab = useHandler((agentId: string) => {
    const ws = store()
    if (ws && taskId) openAgentsTab(ws, taskId, sessionId, agentId, { newTab: true })
  })
  const openCommand = useHandler((command: BackgroundCommand) => {
    const ws = store()
    if (ws && taskId) openCommandTab(ws, taskId, sessionId, command, (viewId) => runtime.terminals.shellOf(viewId))
  })
  const toggle = () => {
    const ws = store()
    if (ws && taskId) toggleAgentsTab(ws, taskId, sessionId)
  }
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  const openRef = useRef(open)
  openRef.current = open
  useEffect(() => {
    const onPanel = (event: Event) => {
      if (!conversationInUse(root.current)) return
      if ((event as CustomEvent<{ panel: string }>).detail.panel === 'agents') toggleRef.current()
    }
    const openHelper = () => {
      try {
        const value = JSON.parse(sessionStorage.getItem('ramu.open-helper') ?? 'null')
        if (value?.parentId === sessionId && typeof value.agentId === 'string') {
          openRef.current(value.agentId)
          sessionStorage.removeItem('ramu.open-helper')
        }
      } catch {
        /* Ignore stale navigation. */
      }
    }
    openHelper()
    window.addEventListener('ramu:chat-panel', onPanel)
    window.addEventListener('ramu:open-helper', openHelper)
    return () => {
      window.removeEventListener('ramu:chat-panel', onPanel)
      window.removeEventListener('ramu:open-helper', openHelper)
    }
  }, [root, sessionId])
  return { open, openInNewTab, openCommand, toggle }
}
