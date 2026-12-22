// Stop, Undo, Unfollow and Don't report back on the card listing the threads a thread's agent started. No React Native in here, so it is
// unit tested.
import type { StartedThread, Task } from '@ramu/shared/types'
import type { ReportAsk, reportDelivery, reportPullRequests } from '@ramu/shared/chat/threadReport'
import type { ThreadLifecycle } from '@ramu/shared/chat/threadLifecycle'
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

/** Whether a started thread still reports back to a thread on its host, so its row offers Don't report back. */
export const reportsBack = (live: Pick<Task, 'startedFrom'> | undefined) => !!live && !!parentThreadId(live)

/** The host takes at most this many threads in one Stop (threads.stopStarted). */
export const STOP_STARTED_MAX = 8

/**
 * Whether a started thread's card shrinks to its heading, row and status: it settled and reports back, so its report
 * says the rest.
 */
export const startedReported = (live: Pick<Task, 'startedFrom'> | undefined, ongoing: boolean) =>
  reportsBack(live) && !ongoing

/**
 * What a card's delivery and pull request lines show, so where the work stands is said once: an open pull request's own
 * line replaces a 'pull-request' delivery line and carries the commit; the delivery line then keeps no commit of its own.
 */
export function deliveryLines(
  delivery: ReturnType<typeof reportDelivery>,
  prs: ReturnType<typeof reportPullRequests>,
): { line: NonNullable<ReturnType<typeof reportDelivery>> | null; commit: string | null } {
  if (!delivery) return { line: null, commit: null }
  const commit = delivery.commit?.text ?? null
  if (!prs.length) return { line: delivery, commit: null }
  if (delivery.state === 'pull-request') return { line: null, commit }
  const { link, ...rest } = delivery
  return { line: link?.kind === 'commit' ? rest : delivery, commit }
}

/** What a started thread asks of the person, by the same rule a report's next step follows: from its live wait. */
export function startedAsk(lifecycle: Pick<ThreadLifecycle, 'waiting'> | undefined): ReportAsk | null {
  const wait = lifecycle?.waiting
  return wait?.on === 'person' ? (wait.why === 'approval' ? 'approval' : wait.why === 'input' ? 'input' : null) : null
}
