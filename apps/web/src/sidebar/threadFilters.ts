// The sidebar thread list's filter, remembered per window for as long as it is open, so Settings and the command menu
// can open the list already narrowed (a project's threads, the archived ones).
import { useSyncExternalStore } from 'react'

/** Which threads the list shows: every open one, only those that need the person or run, or the archived ones. */
export type ThreadShow = 'all' | 'needs-you' | 'running' | 'archived'

export interface ThreadFilters {
  show: ThreadShow
  /** A project by name, alike across hosts; null lists every project. */
  project: string | null
  /** One host's threads only; null lists every paired host's. */
  host: string | null
  /** An identity by name, alike across hosts; null lists every identity's threads. */
  identity: string | null
}

const DEFAULTS: ThreadFilters = { show: 'all', project: null, host: null, identity: null }
const KEY = 'ramu:thread-filters'
const SHOWS: readonly ThreadShow[] = ['all', 'needs-you', 'running', 'archived']
const listeners = new Set<() => void>()

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

function read(): ThreadFilters {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<ThreadFilters> | null
    return {
      show: SHOWS.includes(saved?.show as ThreadShow) ? (saved!.show as ThreadShow) : DEFAULTS.show,
      project: text(saved?.project),
      host: text(saved?.host),
      identity: text(saved?.identity),
    }
  } catch {
    return DEFAULTS
  }
}

let current = typeof sessionStorage === 'undefined' ? DEFAULTS : read()

export function setThreadFilters(change: Partial<ThreadFilters>): void {
  current = { ...current, ...change }
  try {
    sessionStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    /* A window without storage keeps the filter until it closes. */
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
 * Opens the sidebar's thread list narrowed as asked: Settings → Projects opens a project's threads this way, and the
 * command menu and Settings search open the archived ones. Filters not named are cleared, so the list shows what was
 * asked.
 */
export function showThreads(request: { archived?: boolean; project?: string; host?: string }): void {
  setThreadFilters({
    show: request.archived ? 'archived' : 'all',
    project: request.project ?? null,
    host: request.host ?? null,
    identity: null,
  })
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'threads' }))
}
