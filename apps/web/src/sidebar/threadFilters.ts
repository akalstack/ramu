// The sidebar thread list's filter, remembered per window for as long as it is open, so Settings and the command menu
// can open the list already narrowed (a project's threads, the archived ones). The host it narrows to is remembered on
// the device, across windows and restarts, and new chats and threads start there.
import { useSyncExternalStore } from 'react'
import { deviceStorage } from '../deviceStorage'

/** Which threads the list shows: every open one, only those that need the person or run, or the archived ones. */
export type ThreadShow = 'all' | 'needs-you' | 'running' | 'archived'

export interface ThreadFilters {
  show: ThreadShow
  /** A project by name, alike across hosts; null lists every project. */
  project: string | null
  /** One host's threads only, remembered on this device; null lists every paired host's. */
  host: string | null
  /** An identity by name, alike across hosts; null lists every identity's threads. */
  identity: string | null
}

const DEFAULTS: ThreadFilters = { show: 'all', project: null, host: null, identity: null }
const KEY = 'ramu:thread-filters'
const HOST_KEY = 'ramu.thread-host'
/** Set while this window writes the host, so its own change is not read back as another window's. */
let writing = false
const SHOWS: readonly ThreadShow[] = ['all', 'needs-you', 'running', 'archived']
const listeners = new Set<() => void>()

const text = (value: unknown) => (typeof value === 'string' && value ? value : null)

function read(): ThreadFilters {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<ThreadFilters> | null
    return {
      show: SHOWS.includes(saved?.show as ThreadShow) ? (saved!.show as ThreadShow) : DEFAULTS.show,
      project: text(saved?.project),
      host: text(deviceStorage.getItem(HOST_KEY)),
      identity: text(saved?.identity),
    }
  } catch {
    return DEFAULTS
  }
}

let current =
  typeof sessionStorage === 'undefined' ? { ...DEFAULTS, host: text(deviceStorage.getItem(HOST_KEY)) } : read()

export function setThreadFilters(change: Partial<ThreadFilters>): void {
  current = { ...current, ...change }
  if ('host' in change) {
    writing = true
    if (current.host) deviceStorage.setItem(HOST_KEY, current.host)
    else deviceStorage.removeItem(HOST_KEY)
    writing = false
  }
  try {
    const { host: _host, ...session } = current
    sessionStorage.setItem(KEY, JSON.stringify(session))
  } catch {
    /* A window without storage keeps the filter until it closes. */
  }
  for (const listener of listeners) listener()
}

// Another window choosing a host narrows this one's list too.
deviceStorage.subscribe((key) => {
  if (key !== HOST_KEY || writing) return
  const host = text(deviceStorage.getItem(HOST_KEY))
  if (host === current.host) return
  current = { ...current, host }
  for (const listener of listeners) listener()
})

/** The host the sidebar's list is narrowed to, where New chat and New thread start; null for every host. */
export const filteredHost = (): string | null => current.host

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
 * asked; the host stays as this device keeps it unless one is named.
 */
export function showThreads(request: { archived?: boolean; project?: string; host?: string }): void {
  setThreadFilters({
    show: request.archived ? 'archived' : 'all',
    project: request.project ?? null,
    ...(request.host ? { host: request.host } : {}),
    identity: null,
  })
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'threads' }))
}
