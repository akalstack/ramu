import { useSyncExternalStore } from 'react'
import type { MenuEntry } from '../Menu'

/**
 * What the open conversation adds to the menu on its thread's title. The conversation holds the state these entries
 * act on (find, tool calls, continue, merge back), the title bar draws the menu, so the conversation publishes them here.
 */
export interface TitleMenuParts {
  view: MenuEntry[]
  tail: MenuEntry[]
}

interface Published {
  taskId: string
  parts: TitleMenuParts
}

let latest: Published | null = null
let snapshot: Published | null = null
let shownSignature = ''
const listeners = new Set<() => void>()

const notify = () => listeners.forEach((listener) => listener())

/** Entries that run what the conversation published last, however long ago the title bar drew them. */
function forwarded(entries: MenuEntry[]): MenuEntry[] {
  return entries.map((entry) => {
    if (entry.separator || entry.heading !== undefined) return entry
    const key = entry.key
    const run = () => {
      const now = [...(latest?.parts.view ?? []), ...(latest?.parts.tail ?? [])].find((one) => one.key === key)
      if (now && !now.separator && now.heading === undefined) now.onSelect?.()
    }
    return { ...entry, onSelect: run }
  })
}

/**
 * Publishes the entries. The title bar redraws only when `signature` (what the entries show) changes, since the
 * conversation renders on every streamed token; selecting always runs the latest handler.
 */
export function publishTitleMenu(taskId: string, signature: string, parts: TitleMenuParts) {
  latest = { taskId, parts }
  const key = `${taskId}:${signature}`
  if (key === shownSignature) return
  shownSignature = key
  snapshot = { taskId, parts: { view: forwarded(parts.view), tail: forwarded(parts.tail) } }
  notify()
}

export function clearTitleMenu(taskId: string) {
  if (latest?.taskId !== taskId) return
  latest = null
  snapshot = null
  shownSignature = ''
  notify()
}

export function useTitleMenuParts(taskId: string | undefined): TitleMenuParts | null {
  const published = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => snapshot,
  )
  return published && published.taskId === taskId ? published.parts : null
}
