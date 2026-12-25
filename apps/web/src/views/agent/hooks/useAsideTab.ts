import { useEffect, useRef, type RefObject } from 'react'
import { useRowSelect, useRowStoreReader } from '../../../workspace/workspace'
import { asideShowing, openAside, toggleAside } from '../../../chat/asideTabs'
import { conversationInUse } from '../../../lib/conversationInUse'
import type { AsideTarget } from '../types'

/**
 * The chat's Aside is a tab of the workspace panel beside it. This opens or focuses it (about a passage, when there is
 * one), and answers the Toggle aside command (`ramu:chat-panel`) and ⌘⇧A for the chat on screen.
 */
export function useAsideTab({
  taskId,
  sessionId,
  root,
}: {
  taskId: string
  sessionId: string
  root: RefObject<HTMLDivElement | null>
}) {
  const store = useRowStoreReader()
  // Read when called, so the chat is not drawn again for every change in the workspace.
  const showing = useRowSelect((ws) => !!taskId && !!ws && asideShowing(ws, taskId, sessionId))
  const toggle = () => {
    const ws = store()
    if (ws && taskId) toggleAside(ws, taskId, sessionId)
  }
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    const onPanel = (event: Event) => {
      if (!conversationInUse(root.current)) return
      if ((event as CustomEvent<{ panel: string }>).detail.panel === 'aside') toggleRef.current()
    }
    // ⌘⇧A with no text selected opens an aside on the whole chat (a selection is handled by SelectionActions).
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || !event.shiftKey || event.code !== 'KeyA' || event.defaultPrevented)
        return
      if (!conversationInUse(root.current) || document.getSelection()?.toString().trim()) return
      event.preventDefault()
      toggleRef.current()
    }
    window.addEventListener('ramu:chat-panel', onPanel)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('ramu:chat-panel', onPanel)
      window.removeEventListener('keydown', onKey)
    }
  }, [root])
  return {
    open: (target?: AsideTarget) => {
      const ws = store()
      if (ws && taskId) openAside(ws, taskId, sessionId, target)
    },
    toggle,
    showing,
  }
}
