import { useCallback, useSyncExternalStore } from 'react'
import { errorText } from '../lib/errors'
import type { ChangeReview } from '@ramu/shared/types'
import { reviewListReader } from './reviewList'
import { invoke, invokerFor } from '../ipc'
import { useHost } from '../workspace/HostProvider'
import { useHostRuntime } from '../workspace/workspace'
import { useWorkspace } from '../workspace/workspace'
import { notifyError } from '../chat/Notifications'
import { createSharedResource } from '@ramu/shared/workspace/asyncResource'
import type { RamuBridge } from '@ramu/shared/api'

export interface ReviewTarget {
  id: string
  taskId?: string
  fileId?: string
  threadId?: string
  /** The thread the person stays in, such as a chat, with the review in a tab beside it; its own thread otherwise. */
  beside?: string
}
/** `hostInvoke` is the host of `ws` (`useHost().invoke`); it is only needed when `target` has no `taskId`. */
export function openReview(
  ws: ReturnType<typeof useWorkspace>,
  target: ReviewTarget,
  hostInvoke: RamuBridge['invoke'] = invoke,
) {
  const open = (taskId: string) => {
    const at = target.beside ?? taskId
    ws.openTask(at)
    ws.openView(at, {
      kind: 'review',
      taskId,
      reviewId: target.id,
      fileId: target.fileId,
      threadId: target.threadId,
      requestId: crypto.randomUUID(),
    })
  }
  if (target.taskId) open(target.taskId)
  else
    void hostInvoke('reviews.get', target.id).then(
      (review) => open(review.taskId),
      (error) => notifyError(errorText(error), 'Changes'),
    )
}
/**
 * How long a review list waits after a change on the host before it is read again. Changes come in bursts while
 * threads work, and every consumer hears each one; one read after the burst serves them all.
 */
const REVIEWS_SETTLE_MS = 750
const resources = new Map<
  string,
  ReturnType<typeof createSharedResource<ChangeReview[]>> & { invalidateSoon: () => void; reconnected: () => void }
>()
/** One cached review list per host, following only that host's events. */
export function useReviews() {
  const host = useHost().id
  const { on } = useHostRuntime()
  let resource = resources.get(host)
  if (!resource) {
    const reader = reviewListReader(invokerFor(host))
    const shared = createSharedResource<ChangeReview[]>(reader.load, [])
    let timer: ReturnType<typeof setTimeout> | null = null
    resource = {
      ...shared,
      invalidateSoon: () => {
        timer ??= setTimeout(() => {
          timer = null
          shared.invalidate()
        }, REVIEWS_SETTLE_MS)
      },
      reconnected: () => {
        reader.reset()
        shared.invalidate()
      },
    }
    resources.set(host, resource)
  }
  const summaries = resource
  const subscribe = useCallback(
    (listener: () => void) => {
      const changed = on('background:changed', summaries.invalidateSoon)
      const connection = on('background:connection', ({ connected, resumed }) => {
        if (connected && !resumed) summaries.reconnected()
      })
      const off = summaries.subscribe(listener)
      return () => {
        changed()
        connection()
        off()
      }
    },
    [on, summaries],
  )
  const snapshot = useSyncExternalStore(subscribe, summaries.getSnapshot)
  return { reviews: snapshot.value, loaded: snapshot.loaded, error: snapshot.error, reload: summaries.reload }
}
