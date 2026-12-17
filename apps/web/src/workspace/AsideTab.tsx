import { useCallback } from 'react'
import { useViewOnly } from '../composer/useViewOnly'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useAsideHost, useAsideTarget, type AsideView } from '../chat/asideTabs'
import { AsidePanel } from '../views/agent/components/AsidePanel'
import { useAsides } from '../views/agent/hooks/useAsides'
import { useWorkspace } from './workspace'

/**
 * The Aside tab: the conversation's one side chat, in the workspace panel beside it. Its questions, history and
 * actions are the aside panel's own; the chat supplies the model choice and takes what the tab adds to its message.
 */
export function AsideTab({ view }: { view: AsideView }) {
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const asides = useAsides(view.sessionId)
  const target = useAsideTarget(view.sessionId)
  const host = useAsideHost(view.sessionId)
  const task = view.taskId ? ws.task(view.taskId) : undefined
  const close = useCallback(() => {
    if (view.taskId) ws.closeView(view.taskId, view.id)
  }, [ws, view.taskId, view.id])
  return (
    <AsidePanel
      tab
      sessionId={view.sessionId}
      asides={asides}
      readOnly={viewOnly}
      open={target}
      chat={!!task && isConversation(task)}
      taskId={view.taskId}
      settings={host?.settings}
      onClose={close}
      onQuote={(text) => host?.onQuote(text)}
      onPromote={(draft) => host?.onPromote(draft)}
    />
  )
}
