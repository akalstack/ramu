import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { latestReview } from '@ramu/shared/review/reviewGroups'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { useReviews } from '../git/reviews'
import { useGitChanges } from '../git/useGitChangeCount'
import { useHost } from '../workspace/HostProvider'
import { terminalTargetTitle, useChatPanelTarget } from '../workspace/panelTarget'
import { usePaneLive } from '../lib/paneLive'
import { useWorkspace } from '../workspace/workspace'
import { changeRows } from './changeRows'
import { changesKey, useChangesChoice, type ChangesScope } from './changesChoice'

/** Another thread's changes, read in a tab beside the thread the person is in. */
export interface ChangesTarget {
  taskId: string
  /** Opens on this run's changes (an earlier revision, a file, a discussion) instead of the latest. */
  review?: { id: string; fileId?: string; threadId?: string; requestId?: string }
}

/** Whose files and changes a panel shows: its thread's, the project or worktree picked in a chat, or `target`'s. */
export function usePanelCheckout(taskId: string, target?: ChangesTarget) {
  const ws = useWorkspace()
  const picker = useChatPanelTarget(target ? null : taskId)
  const picked = picker.showPicker ? picker.target : null
  const checkoutId = target?.taskId ?? picked?.contextId ?? taskId
  // A thread read beside a chat may never have been opened in this window, so its checkout is not read yet.
  const unread = checkoutId !== taskId && !ws.bindings[checkoutId]
  const refreshBindings = ws.refreshBindings
  useEffect(() => {
    if (unread) void refreshBindings(checkoutId).catch(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread; the function is not stable
  }, [unread, checkoutId])
  return {
    picker,
    picked,
    checkoutId,
    terminalTitle: picked ? terminalTargetTitle(picked) : undefined,
    /** The thread whose worktree is picked: read-only here while its agent works in it. */
    worktree: picked?.kind === 'worktree' ? picked : null,
  }
}
export type PanelCheckout = ReturnType<typeof usePanelCheckout>

/**
 * The changes of a panel's checkout, one repository at a time, as chosen in it. The file column and the Changes tab
 * both read this, so the files listed are the ones the diff is of.
 */
export function useCheckoutChanges(checkout: Pick<PanelCheckout, 'checkoutId' | 'worktree'>, target?: ChangesTarget) {
  const { checkoutId: taskId, worktree } = checkout
  const ws = useWorkspace()
  const { id: host } = useHost()
  const [choice, choose] = useChangesChoice(changesKey(host, target ? `thread:${taskId}` : ws.workspaceOf(taskId)))
  const ready = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready')
  const bindings = ready.filter((b) => !b.folderOnly)
  const { statuses } = useGitChanges(taskId, bindings)
  // Starts on the first repository with changes and stays there, so a commit in it never moves the view to another.
  const first =
    statuses.length === bindings.length
      ? (statuses.find(({ status }) => status.entries.length) ?? statuses[0])?.repoId
      : undefined
  useEffect(() => {
    if (!choice.repoId && first) choose({ repoId: first })
  }, [choice.repoId, first, choose])
  const binding = bindings.find((b) => b.repoId === choice.repoId) ?? bindings[0]
  const status = statuses.find((entry) => entry.repoId === binding?.repoId)?.status ?? null

  const { reviews } = useReviews()
  const pinned = target ? target.review : choice.review?.taskId === taskId ? choice.review : undefined
  const review = (pinned && reviews.find((entry) => entry.id === pinned.id)) || latestReview(reviews, taskId)
  // Opening the same tab for another file or discussion of the run brings it back to that run's changes.
  const request = target?.review && (target.review.requestId ?? target.review.id)
  useEffect(() => {
    if (request && choice.followed !== request) choose({ scope: 'turn', reviewFile: null, followed: request })
  }, [request, choice.followed, choose])

  const live = usePaneLive()
  const writer = useQuery({
    queryKey: ipcQueryKeyOn(host, 'files.writer', taskId, binding?.repoId ?? ''),
    queryFn: () => queryInvokerFor(host)('files.writer', taskId, binding!.repoId),
    enabled: !!worktree && !!binding,
    refetchInterval: worktree && live ? 5000 : false,
    retry: false,
  })
  const writing = !!worktree && !!writer.data?.active
  const readOnlyThread = worktree?.running
    ? { id: worktree.threadId, title: worktree.label }
    : writing
      ? ws.task(worktree.threadId)
      : undefined

  const rows = changeRows(status?.entries ?? [])
  const { file } = choice
  const shownRow =
    (file && rows.find((row) => row.entry.path === file.path && row.staged === file.staged)) ||
    (file && rows.findLast((row) => row.entry.path === file.path)) ||
    rows[0]
  const scope: ChangesScope =
    choice.scope && (choice.scope !== 'turn' || review)
      ? choice.scope
      : status && !status.entries.length && review
        ? 'turn'
        : 'uncommitted'
  return {
    choice,
    choose,
    ready,
    bindings,
    statuses,
    binding,
    status,
    review,
    pinned,
    scope,
    shownRow,
    readOnly: !!worktree?.running || writing,
    readOnlyThread,
  }
}
export type CheckoutChanges = ReturnType<typeof useCheckoutChanges>
