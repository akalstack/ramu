import { useEffect, useRef } from 'react'
import { openReview, useReviews } from '../../git/reviews'
import { useGitChanges } from '../../git/useGitChangeCount'
import { useWorkspace } from '../../workspace/workspace'

/**
 * What Review changes (⌘D) opens for a thread: its own changes when its agent changed files, else Source Control while the
 * checkout has any. Null when there is nothing to review. ⌘D runs it while the thread is shown.
 */
export function useReviewChanges(sessionId: string, taskId: string | undefined) {
  const ws = useWorkspace()
  const { reviews } = useReviews()
  const review = reviews.find((entry) => entry.sessionId === sessionId && entry.files.length > 0)
  const checkout = useGitChanges(taskId ?? null, taskId ? (ws.bindings[taskId] ?? []) : [])
  const open = review
    ? () => openReview(ws, { id: review.id, taskId: review.taskId })
    : checkout.count > 0
      ? () => ws.setSidebar('scm')
      : null
  return open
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
