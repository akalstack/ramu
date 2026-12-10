import { useState } from 'react'
import { forkedFrom, forkHasOwnCheckout } from '@ramu/shared/chat/threadFork'
import type { AgentSessionInfo } from '@ramu/shared/types'
import { notify } from '@/components/app-toaster'
import { notifyError } from '../../../chat/Notifications'
import { t } from '../../../i18n'
import { useHost } from '../../../workspace/HostProvider'
import { errorText } from '../../../workspace/TaskPane'
import { useWorkspaceActions, useWorkspaceTask } from '../../../workspace/workspace'

/**
 * **Fork from here** on a reply of this thread, and **Merge back** when this thread is a fork: the thread it came from,
 * whether the fork has its own branch, and the dialog's state.
 */
export function useThreadFork(session: AgentSessionInfo | null) {
  const ws = useWorkspaceActions()
  const host = useHost()
  const { invoke } = host
  const [forking, setForking] = useState(false)
  const [merging, setMerging] = useState<'confirm' | 'busy' | null>(null)
  const [mergeError, setMergeError] = useState<string | null>(null)
  const task = useWorkspaceTask(host.id, session?.taskId ?? '')
  const origin = task?.startedFrom
  const sourceId = forkedFrom(origin) && !origin?.host ? (origin?.taskId ?? null) : null
  const source = useWorkspaceTask(host.id, sourceId ?? '')

  const forkFromReply = async (seq: number) => {
    if (!session || session.parentId || forking) return
    setForking(true)
    try {
      const started = await invoke('threads.fork', session.id, seq)
      await ws.refresh()
      ws.openTask(started.taskId)
    } catch (error) {
      notifyError(errorText(error), t('Fork from here'))
    } finally {
      setForking(false)
    }
  }

  const mergeBack = async (choice: { deliver: boolean; done: boolean }) => {
    if (!task || !sourceId) return
    setMerging('busy')
    setMergeError(null)
    try {
      const result = await invoke('threads.mergeBack', task.id, choice)
      setMerging(null)
      await ws.refresh()
      notify.add({
        title: t('Merged back into {0}', { 0: source?.title ?? origin?.title ?? '' }),
        ...(result.delivering ? { description: t('Delivering this fork’s branch.') } : {}),
        actionProps: { children: t('Open thread'), onClick: () => ws.openTask(result.threadId) },
      })
    } catch (error) {
      setMerging('confirm')
      setMergeError(errorText(error))
    }
  }

  return {
    forking,
    forkFromReply,
    /** The thread this fork came from, when this thread is a fork whose thread is still here. */
    mergeTarget: sourceId ? { taskId: sourceId, title: source?.title ?? origin?.title ?? '' } : null,
    ownCheckout: !!task && !!source && forkHasOwnCheckout(task, source),
    merging,
    mergeError,
    openMerge: () => {
      setMergeError(null)
      setMerging('confirm')
    },
    closeMerge: () => setMerging(null),
    mergeBack,
  }
}
