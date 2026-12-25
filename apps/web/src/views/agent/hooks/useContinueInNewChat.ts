import { useState } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { clipText } from '@ramu/shared/text'
import { NO_PROJECT, type AgentSessionInfo, type AgentSettings } from '@ramu/shared/types'
import { useHost } from '../../../workspace/HostProvider'
import { errorText } from '../../../workspace/TaskPane'
import { useWorkspaceActions } from '../../../workspace/workspace'
import { beginThread } from '../../../workspace/beginThread'

/**
 * 'Continue in new project' or "…thread": a fresh one that opens with this one's transcript as hidden context. A chat goes
 * on in a new chat with Ramu; a thread in a new thread on the same checkout or, for a thread on the project's checkout,
 * a new worktree that brings its uncommitted changes.
 */
export function useContinueInNewChat({
  session,
  pendingSettings,
  setError,
}: {
  session: AgentSessionInfo | null
  pendingSettings: AgentSettings | null
  setError: (message: string | null) => void
}) {
  const ws = useWorkspaceActions()
  const { invoke } = useHost()
  const [continuing, setContinuing] = useState(false),
    [confirmContinue, setConfirmContinue] = useState(false)
  const previous = session ? ws.task(session.taskId) : undefined
  /** Only a thread on the project's own checkout can move to a worktree; one already in a worktree has its own. */
  const canUseWorktree = !!previous && previous.projectId !== NO_PROJECT && previous.mode === 'current'
  const continueInNewChat = async (worktree = false) => {
    if (!session || !previous) return
    setContinuing(true)
    try {
      if (isConversation(previous)) {
        const prompt = await invoke('agent.continuationPrompt', session.id)
        const { taskId } = await invoke('chats.start')
        await invoke('tasks.rename', taskId, clipText(`Continue: ${previous.title}`, 60))
        await invoke('agent.start', taskId, prompt, pendingSettings ?? session.settings, [], [])
        await ws.refresh()
        ws.openTask(taskId)
        return
      }
      if (worktree && canUseWorktree) {
        // The host creates the worktree, copies the uncommitted changes and links both threads in one call.
        const started = await invoke('threads.continueInWorktree', session.id, pendingSettings ?? undefined)
        await ws.refresh()
        ws.openTask(started.taskId)
        return
      }
      const prompt = await invoke('agent.continuationPrompt', session.id)
      await beginThread(
        ws,
        invoke,
        {
          projectId: previous.projectId,
          title: clipText(`Continue: ${previous.title}`, 60),
          mode: previous.mode,
          workspaceId: previous.workspaceId ?? undefined,
        },
        prompt,
        { settings: pendingSettings ?? session.settings },
      )
    } catch (e) {
      setError(errorText(e))
    } finally {
      setContinuing(false)
      setConfirmContinue(false)
    }
  }
  return { continuing, confirmContinue, setConfirmContinue, continueInNewChat, canUseWorktree }
}
