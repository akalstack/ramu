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
/** Threads whose reviews stay read after they are left, so going back shows them at once. */
const KEPT_THREADS = 40
type ReviewsResource = ReturnType<typeof createSharedResource<ChangeReview[]>> & {
  invalidateSoon: () => void
  reconnected: () => void
  /** How many places show it. */
  shown: number
}
const resources = new Map<string, ReviewsResource>()
const noReviews = createSharedResource<ChangeReview[]>(async () => [], [])

function resourceOf(host: string, taskId: string): ReviewsResource {
  const key = `${host} ${taskId}`
  const known = resources.get(key)
  if (known) return known
  const reader = reviewListReader(invokerFor(host), taskId)
  const shared = createSharedResource<ChangeReview[]>(reader.load, [])
  let timer: ReturnType<typeof setTimeout> | null = null
  const resource: ReviewsResource = {
    ...shared,
    shown: 0,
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
  if (resources.size >= KEPT_THREADS)
    for (const [old, entry] of resources)
      if (!entry.shown) {
        resources.delete(old)
        break
      }
  resources.set(key, resource)
  return resource
}

/** One thread's cached reviews, newest first, following only its host's events; none without a thread. */
export function useReviews(taskId: string | null | undefined) {
  const host = useHost().id
  const { on } = useHostRuntime()
  const resource = taskId ? resourceOf(host, taskId) : null
  const subscribe = useCallback(
    (listener: () => void) => {
      if (!resource) return () => {}
      resource.shown += 1
      const changed = on('background:changed', resource.invalidateSoon)
      const connection = on('background:connection', ({ connected, resumed }) => {
        if (connected && !resumed) resource.reconnected()
      })
      const off = resource.subscribe(listener)
      return () => {
        resource.shown -= 1
        changed()
        connection()
        off()
      }
    },
    [on, resource],
  )
  const shown = resource ?? noReviews
  const snapshot = useSyncExternalStore(subscribe, shown.getSnapshot)
  return { reviews: snapshot.value, loaded: snapshot.loaded, error: snapshot.error, reload: shown.reload }
}
