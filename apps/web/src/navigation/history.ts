// What this window showed, in order, for Back and Forward. Framework-free so the rules can be tested; the shell
// records and applies locations.
import { sectionOf } from '@ramu/shared/sections'
import type { WorkspaceUiState } from '@ramu/shared/types'

/** A place in the window: a section's list on a host, and the thread in its center if any. */
export interface NavLocation {
  host: string
  sidebar: WorkspaceUiState['sidebar']
  taskId: string | null
  /** What New thread was starting in: a project, a chat, or null for no project. Not a place of its own. */
  composing?: string | null
}

/** Enough to go back a long way without holding on to every thread ever opened. */
const LIMIT = 100

/** Threads' workspace tools (Explorer, Search, Source Control) are one place with its thread list. */
export function sameLocation(a: NavLocation | undefined, b: NavLocation): boolean {
  if (!a || a.host !== b.host || a.taskId !== b.taskId) return false
  return sectionOf(a.sidebar) === sectionOf(b.sidebar) && (a.sidebar === 'work') === (b.sidebar === 'work')
}

export function createNavHistory() {
  let entries: NavLocation[] = []
  let index = -1
  const step = (delta: 1 | -1, usable: (location: NavLocation) => boolean): NavLocation | null => {
    for (let at = index + delta; at >= 0 && at < entries.length; at += delta) {
      if (!usable(entries[at]!)) continue
      index = at
      return entries[at]!
    }
    return null
  }
  return {
    /** The window now shows `location`. Going somewhere new drops what Forward would have returned to. */
    record(location: NavLocation) {
      if (sameLocation(entries[index], location)) {
        entries[index] = location
        return
      }
      entries = [...entries.slice(0, index + 1), location].slice(-LIMIT)
      index = entries.length - 1
    },
    /** The place before this one that can still be opened, which becomes the current one; null at the start. */
    /** Whether Back (-1) or Forward (1) has somewhere to go, without going there. */
    can: (delta: 1 | -1, usable: (location: NavLocation) => boolean = () => true) =>
      entries.some((entry, at) => (at - index) * delta > 0 && usable(entry)),
    back: (usable: (location: NavLocation) => boolean = () => true) => step(-1, usable),
    forward: (usable: (location: NavLocation) => boolean = () => true) => step(1, usable),
  }
}
