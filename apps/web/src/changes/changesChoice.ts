import { useCallback, useSyncExternalStore } from 'react'
import type { ViewDescriptor } from '@ramu/shared/types'
import type { ViewInput } from '../workspace/workspaceModel'

export type ChangesScope = 'uncommitted' | 'branch' | 'turn' | 'commits'

/** What the changes of one checkout show. The file column and the Changes tab both read it, so they never disagree. */
export interface ChangesChoice {
  /** Null until picked or first read. */
  repoId: string | null
  /** Null until picked: what is uncommitted, or the last turn's changes when the checkout is clean. */
  scope: ChangesScope | null
  /** What the Branch scope was picked to compare `branch` with; null for the default (see compareBase). */
  base: { name: string; branch: string | null } | null
  commit: { oid: string; title: string } | null
  /** The uncommitted file whose diff is shown; null for the first one. */
  file: { path: string; staged: boolean | 'all' } | null
  /** The file picked in the shown branch comparison or commit; `request` brings it into view again when picked twice. */
  comparedFile: { path: string; request: string } | null
  /** A run opened on purpose instead of the thread's latest. */
  review: ({ id: string; taskId: string } & ReviewPlace) | null
  /** The file picked in the shown run; `request` brings it into view again when it is picked twice. */
  reviewFile: { id: string; request: string } | null
  /** The last request of a tab of another thread's changes that was followed, so going back to it asks nothing again. */
  followed: string | null
}
interface ReviewPlace {
  fileId?: string
  threadId?: string
  requestId?: string
}

const NOTHING_CHOSEN: ChangesChoice = {
  repoId: null,
  scope: null,
  base: null,
  commit: null,
  file: null,
  comparedFile: null,
  review: null,
  reviewFile: null,
  followed: null,
}

const choices = new Map<string, ChangesChoice>()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Threads of one checkout share its choice; another thread's changes read beside this one have their own. */
export const changesKey = (hostId: string, workspace: string) => `${hostId}:${workspace}`
export const changesChoice = (key: string) => choices.get(key) ?? NOTHING_CHOSEN

/** Another repository starts over: a file, commit or branch belongs to the one it was picked in. */
export function chooseChanges(key: string, patch: Partial<ChangesChoice>) {
  const current = changesChoice(key)
  const moved = patch.repoId !== undefined && current.repoId !== null && patch.repoId !== current.repoId
  choices.set(key, { ...(moved ? { ...NOTHING_CHOSEN, followed: current.followed } : current), ...patch })
  for (const listener of listeners) listener()
}

export function useChangesChoice(key: string) {
  const choice = useSyncExternalStore(subscribe, () => changesChoice(key))
  const choose = useCallback((patch: Partial<ChangesChoice>) => chooseChanges(key, patch), [key])
  return [choice, choose] as const
}

/**
 * What a view asks the thread's one Changes tab to show: a file's uncommitted change, or the thread's own run or
 * checkout. Null for views with a tab of their own, such as a commit, a stash or another thread's changes.
 */
export function changesRequest(
  view: ViewInput | ViewDescriptor,
  isOwn: (taskId: string) => boolean,
): Partial<ChangesChoice> | null {
  if (view.kind === 'diff' && !view.oid && !view.stash)
    return { repoId: view.repoId, scope: 'uncommitted', file: { path: view.path, staged: view.staged } }
  if (view.kind === 'checkout' && isOwn(view.taskId)) return { scope: null }
  if (view.kind === 'review' && isOwn(view.taskId))
    return {
      scope: 'turn',
      commit: null,
      reviewFile: null,
      review: {
        id: view.reviewId,
        taskId: view.taskId,
        fileId: view.fileId,
        threadId: view.threadId,
        requestId: view.requestId,
      },
    }
  return null
}
