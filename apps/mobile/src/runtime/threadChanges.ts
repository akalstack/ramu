import { useEffect, useState } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import type { RamuMethods } from '@ramu/shared/api'
import type { Chat } from './types'

/** What Review changes opens for a thread, and how many lines that changes. */
export interface ThreadChanges {
  added: number
  removed: number
  /** The files its agent changed, or what is uncommitted in its checkout when there is no such review. */
  screen: '/chat/[id]/changes' | '/chat/[id]/scm'
}

type Invoke = <M extends keyof RamuMethods>(
  method: M,
  ...args: Parameters<RamuMethods[M]>
) => Promise<Awaited<ReturnType<RamuMethods[M]>>>

/** As on the desktop: the newest review with files, else the checkout's uncommitted changes; null when neither. */
export async function readThreadChanges(
  invoke: Invoke,
  thread: Pick<Chat, 'taskId' | 'sessionId' | 'status' | 'projectId' | 'channel'>,
): Promise<ThreadChanges | null> {
  const review = thread.sessionId
    ? latestReview(await invoke('reviews.list', thread.sessionId), thread.taskId)
    : undefined
  if (review)
    return {
      added: review.files.reduce((sum, file) => sum + (file.addedLines ?? 0), 0),
      removed: review.files.reduce((sum, file) => sum + (file.removedLines ?? 0), 0),
      screen: '/chat/[id]/changes',
    }
  // A chat's checkout is not its own work, so a chat offers only what its agent changed.
  if (thread.status === 'archived' || isConversation(thread)) return null
  let added = 0
  let removed = 0
  let changed = false
  for (const binding of await invoke('tasks.bindings', thread.taskId)) {
    if (binding.setupState !== 'ready' || binding.folderOnly) continue
    if (!(await invoke('git.status', thread.taskId, binding.repoId)).entries.length) continue
    changed = true
    const lines = await invoke('git.lineStats', thread.taskId, binding.repoId)
    added += lines.added
    removed += lines.removed
  }
  return changed ? { added, removed, screen: '/chat/[id]/scm' } : null
}

/** Kept by thread so a transcript row drawn again shows its button at once. */
const known = new Map<string, ThreadChanges | null>()

/** `thread`'s changes, read again as it works and settles. */
export function useThreadChanges(
  invoke: <M extends keyof RamuMethods>(
    computerId: string,
    method: M,
    ...args: Parameters<RamuMethods[M]>
  ) => Promise<Awaited<ReturnType<RamuMethods[M]>>>,
  online: boolean,
  thread: Chat,
): ThreadChanges | null {
  const { id, computerId, taskId, sessionId, status, lastActiveAt, projectId, channel } = thread
  const [changes, setChanges] = useState(() => known.get(id) ?? null)
  useEffect(() => {
    setChanges(known.get(id) ?? null)
    if (!online) return
    let alive = true
    void readThreadChanges((method, ...args) => invoke(computerId, method, ...args), {
      taskId,
      sessionId,
      status,
      projectId,
      channel,
    })
      .then((next) => {
        known.set(id, next)
        if (alive) setChanges(next)
      })
      // An unreadable checkout keeps what was last known; the Changes screen reports its own failures.
      .catch(() => {})
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when the thread moves on; `invoke` is not stable
  }, [id, computerId, taskId, sessionId, status, lastActiveAt, online])
  return changes
}
