// Stop, Undo, Unfollow and Don't report back on the card listing the threads a thread's agent started. No React Native in here, so it is
// unit tested.
import type { StartedThread, Task } from '@ramu/shared/types'
import { parentThreadId } from '@ramu/shared/workThreads'

type Live = Pick<Task, 'status' | 'doneAt' | 'followedBy' | 'hold'> & { computerId: string; taskId: string }

/** The host's live copy of a started thread; one on another host, or one that failed to start, has none here. */
export function startedLive<C extends Live>(
  thread: StartedThread,
  chats: readonly C[],
  computerId: string,
): C | undefined {
  if (!thread.taskId || thread.host || thread.error) return undefined
  return chats.find((chat) => chat.computerId === computerId && chat.taskId === thread.taskId)
}

/** The started threads still going on this host, which Stop and Undo act on; none once each is done or archived. */
export function openStartedIds(
  threads: readonly StartedThread[],
  chats: readonly Live[],
  computerId: string,
): string[] {
  return threads.flatMap((thread) => {
    const live = startedLive(thread, chats, computerId)
    return live && !live.doneAt && live.status !== 'archived' ? [live.taskId] : []
  })
}

/**
 * Whether Stop has anything to stop among the started threads still going: one at work, asking, or waiting on its
 * host. A thread that finished its turn has nothing left for it.
 */
export function anyStoppable(threads: readonly StartedThread[], chats: readonly Live[], computerId: string): boolean {
  return threads.some((thread) => {
    const live = startedLive(thread, chats, computerId)
    return !!live && !live.doneAt && (live.status === 'running' || live.status === 'needs-input' || !!live.hold)
  })
}

/** Whether the starting thread follows this started one, so its reports come here; Unfollow stops that. */
export const followsStarted = (live: Pick<Task, 'followedBy'> | undefined, followerTaskId: string | undefined) =>
  !!followerTaskId && !!live?.followedBy?.some((follower) => follower.taskId === followerTaskId)

/** Whether a started thread still reports back to a thread on its host, so holding its row can offer Don't report back. */
export const reportsBack = (live: Pick<Task, 'startedFrom'> | undefined) => !!live && !!parentThreadId(live)

/** The host takes at most this many threads in one Stop (threads.stopStarted). */
export const STOP_STARTED_MAX = 8
