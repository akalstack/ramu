// The thread list's filters (state, project and identity), remembered per window for as long as it is open. The host filter is
// the app's host scope, which Needs you follows as well.
import { useSyncExternalStore } from 'react'
import {
  DEFAULT_THREAD_FILTERS,
  type ThreadFilters as SharedFilters,
  type ThreadStatusFilter,
} from '@ramu/shared/threadList'
import { setHostScope } from '../workspace/computers'

/** `identity` is an identity's id, alike across hosts since copying settings keeps it; null lists every identity. */
export interface ThreadFilters extends SharedFilters {
  identity: string | null
  /** How the open threads are grouped: by what they need from the person, or as a board by lifecycle state. */
  grouping: 'needs' | 'board'
}

const DEFAULTS: ThreadFilters = { ...DEFAULT_THREAD_FILTERS, identity: null, grouping: 'needs' }
const KEY = 'ramu:thread-filters'
const STATUSES: readonly ThreadStatusFilter[] = ['active', 'done', 'archived', 'all']
const listeners = new Set<() => void>()

function read(): ThreadFilters {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<ThreadFilters> | null
    return {
      status: STATUSES.includes(saved?.status as ThreadStatusFilter)
        ? (saved!.status as ThreadStatusFilter)
        : DEFAULTS.status,
      project: typeof saved?.project === 'string' && saved.project ? saved.project : null,
      identity: typeof saved?.identity === 'string' && saved.identity ? saved.identity : null,
      grouping: saved?.grouping === 'board' ? 'board' : 'needs',
    }
  } catch {
    return DEFAULTS
  }
}

let current = typeof sessionStorage === 'undefined' ? DEFAULTS : read()

/** Every filter back to its default: Active, all projects, all identities. The host filter and grouping stay. */
export const clearThreadFilters = () => setThreadFilters({ ...DEFAULTS, grouping: current.grouping })

/** Whether any filter other than the host's narrows the list. */
export const isFiltered = (filters: ThreadFilters) =>
  filters.status !== DEFAULTS.status || filters.project !== null || filters.identity !== null

export function setThreadFilters(change: Partial<ThreadFilters>): void {
  current = { ...current, ...change }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* A window without storage keeps the filters until it closes. */
  }
  for (const listener of listeners) listener()
}

export function useThreadFilters(): ThreadFilters {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    () => current,
  )
}

/**
 * Shows the Threads section's list filtered as asked: Settings → Projects opens a project's threads this way, and the
 * command menu and Settings search open archived ones. Filters not named are cleared, so the list shows what was asked.
 */
export function showThreads(request: { status?: ThreadStatusFilter; project?: string; host?: string }): void {
  setThreadFilters({
    status: request.status ?? 'active',
    project: request.project ?? null,
    identity: null,
  })
  if (request.host !== undefined) setHostScope(request.host)
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'threads' }))
}
