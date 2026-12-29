import { useEffect, useRef } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import { parentThreadId } from '@ramu/shared/workThreads'
import type { RamuBridge } from '@ramu/shared/api'
import type { ChangeFile, ChangeReview, ViewDescriptor } from '@ramu/shared/types'
import { openReview, useReviews } from '../../git/reviews'
import { threadReviews } from '../../git/reviewList'
import { useGitChanges } from '../../git/useGitChangeCount'
import { notifyError } from '../../chat/Notifications'
import { errorText } from '../../lib/errors'
import { t } from '../../i18n'
import { useWorkspace, type WorkspaceApi } from '../../workspace/workspace'

/**
 * What Review changes (⌘D) opens for a thread: its own changes when its agent changed files, else Source Control while the
 * checkout has any. Null when there is nothing to review. ⌘D runs it while the thread is shown.
 */
export function useReviewChanges(sessionId: string, taskId: string | undefined) {
  const ws = useWorkspace()
  const { reviews } = useReviews(taskId)
  const review = reviews.find((entry) => entry.sessionId === sessionId && entry.files.length > 0)
  const checkout = useGitChanges(taskId ?? null, taskId ? (ws.bindings[taskId] ?? []) : [])
  const open = review
    ? () => openReview(ws, { id: review.id, taskId: review.taskId })
    : checkout.count > 0
      ? () => ws.setSidebar('scm')
      : null
  return open
}

/** `from` is the thread the person is in, which keeps them there while the changes open beside it. */
function openThreadChanges(ws: WorkspaceApi, taskId: string, review: ChangeReview | undefined, from: string | null) {
  if (review) return openReview(ws, { id: review.id, taskId: review.taskId, beside: from ?? undefined })
  if (from && from !== taskId) return ws.openView(from, { kind: 'checkout', taskId })
  ws.openTask(taskId)
  ws.openTool(taskId, 'scm')
}

/**
 * Review changes for a thread the person is not in, such as one a chat started: its line counts and what opens them.
 * Null while there is nothing to review, or no thread on this host.
 */
export function useThreadChanges(taskId: string | null) {
  const ws = useWorkspace()
  const { reviews } = useReviews(taskId)
  const review = taskId ? latestReview(reviews, taskId) : undefined
  const task = taskId ? ws.tasks.find((entry) => entry.id === taskId) : undefined
  // A thread without a review can still have uncommitted work, such as while its first turn runs. A chat's checkout
  // is not its own work, so a chat offers only what its agent changed.
  const unreviewed = !review && task && task.status !== 'archived' && !isConversation(task) ? task.id : null
  const bindings = unreviewed ? ws.bindings[unreviewed] : undefined
  const unread = !!unreviewed && !bindings
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (unread) void refreshBindings(unreviewed).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; the function is not stable
  }, [unread, unreviewed])
  const checkout = useGitChanges(unreviewed, bindings ?? [], true)
  if (!taskId || (!review && !checkout.count)) return null
  const files: Pick<ChangeFile, 'binary' | 'addedLines' | 'removedLines'>[] = review
    ? review.files
    : [{ binary: false, addedLines: checkout.added, removedLines: checkout.removed }]
  return { files, open: () => openThreadChanges(ws, taskId, review, ws.ui.activeTaskId) }
}

async function hasCheckoutChanges(invoke: RamuBridge['invoke'], taskId: string) {
  const bindings = await invoke('tasks.bindings', taskId)
  for (const binding of bindings) {
    if (binding.setupState !== 'ready' || binding.folderOnly) continue
    if ((await invoke('git.status', taskId, binding.repoId)).entries.length) return true
  }
  return false
}

/** The started thread a chat's ⌘D opened last, so the next press moves on. `review` is null for Source Control. */
let opened: { chat: string; thread: string; review: string | null; newest: string } | null = null
let searching = false

/** Whether the window still shows what a chat's ⌘D opened, `active` being the shown thread's selected view. */
export const showsStartedReview = (ws: WorkspaceApi, active: ViewDescriptor | undefined) =>
  !!opened &&
  ws.ui.activeTaskId === opened.chat &&
  (opened.review
    ? active?.kind === 'review' && active.reviewId === opened.review
    : active?.kind === 'checkout' && active.taskId === opened.thread)

/**
 * ⌘D in a chat: reviews the newest thread it started that has changes, and the one before it on the next press. False
 * where that does not apply, so the shown thread reviews its own changes. `fallback` runs when none has any.
 */
export function reviewStartedThread(
  ws: WorkspaceApi,
  invoke: RamuBridge['invoke'],
  active: ViewDescriptor | undefined,
  fallback: () => void,
): boolean {
  const shown = ws.tasks.find((task) => task.id === ws.ui.activeTaskId)
  const chat = showsStartedReview(ws, active) ? opened!.chat : shown && isConversation(shown) ? shown.id : null
  if (!chat) return false
  const threads = ws.tasks
    .filter((task) => parentThreadId(task) === chat && task.status !== 'archived')
    .sort((a, b) => b.createdAt - a.createdAt)
  if (!threads.length) return false
  if (searching) return true
  searching = true
  const newest = threads[0]!.id
  const last = opened?.chat === chat && opened.newest === newest ? opened.thread : null
  const from = threads.findIndex((thread) => thread.id === last) + 1
  void (async () => {
    for (let step = 0; step < threads.length; step++) {
      const thread = threads[(from + step) % threads.length]!
      const review = latestReview(await threadReviews(invoke, thread.id), thread.id)
      // One thread whose checkout cannot be read, such as a removed worktree, does not stop the search.
      if (!review && !(await hasCheckoutChanges(invoke, thread.id).catch(() => false))) continue
      opened = { chat, thread: thread.id, review: review?.id ?? null, newest }
      return openThreadChanges(ws, thread.id, review, chat)
    }
    fallback()
  })()
    .catch((error: unknown) => notifyError(errorText(error), t('Review changes')))
    .finally(() => {
      searching = false
    })
  return true
}

/** Runs Review changes when ⌘D asks for it while this thread is shown. */
export function useReviewShortcut(open: (() => void) | null, visible: boolean) {
  const latest = useRef(open)
  latest.current = open
  useEffect(() => {
    if (!visible) return
    const run = () => latest.current?.()
    window.addEventListener('ramu:review-changes', run)
    return () => window.removeEventListener('ramu:review-changes', run)
  }, [visible])
}
