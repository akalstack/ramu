// What is on screen over the app: sheets, full-screen viewers and menus. iOS presents one thing at a time from a
// screen, and asked for a second while one is still up or leaving it shows nothing, or an invisible layer that takes
// every touch until the app is restarted. Whatever opens something waits here. No React Native in here.

export type SurfaceKind = 'sheet' | 'screen'

export interface Surface {
  /** Asked to go: it stays until `dismissed`, or for `backupMs` when the system never says. */
  closing(backupMs: number): void
  /** The system says it has left the screen. */
  dismissed(): void
}

interface Entry {
  kind: SurfaceKind
  leaving: boolean
  close(): void
}

/** A press still does something when a dismissal never arrives. */
export const PRESENTATION_LIMIT_MS = 2000

const surfaces = new Set<Entry>()
const listeners = new Set<() => void>()
const changed = () => {
  for (const listener of [...listeners]) listener()
}

export function presentSurface(kind: SurfaceKind, close: () => void = () => {}): Surface {
  const entry: Entry = { kind, leaving: false, close }
  let backup: ReturnType<typeof setTimeout> | undefined
  const gone = () => {
    clearTimeout(backup)
    if (surfaces.delete(entry)) changed()
  }
  surfaces.add(entry)
  changed()
  return {
    closing(backupMs) {
      entry.leaving = true
      backup = setTimeout(gone, backupMs)
    },
    dismissed() {
      if (entry.leaving) gone()
    },
  }
}

const leaving = () => [...surfaces].some((entry) => entry.leaving)

/** Long enough for the close a press asked for to reach the screen, so it counts as leaving. */
const COMMIT_MS = 50

/**
 * Runs what a press asked for once nothing it closed is still leaving. A sheet that stays open, such as the parent of
 * the one closing, does not hold it up. Returns a cancel.
 */
export function afterDismissals(run: () => void, limitMs = PRESENTATION_LIMIT_MS): () => void {
  let limit: ReturnType<typeof setTimeout> | undefined
  let check: (() => void) | undefined
  const cancel = () => {
    clearTimeout(commit)
    clearTimeout(limit)
    if (check) listeners.delete(check)
  }
  const finish = () => {
    cancel()
    run()
  }
  const commit = setTimeout(() => {
    if (!leaving()) return finish()
    check = () => {
      if (!leaving()) finish()
    }
    limit = setTimeout(finish, limitMs)
    listeners.add(check)
  }, COMMIT_MS)
  return cancel
}

/**
 * For what opens by itself, such as a waiting question: runs once nothing at all is over the app and it has stayed so
 * for `settleMs`, so it never competes with something the person just asked for. Returns a cancel.
 */
export function whenUncovered(run: () => void, settleMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cancel = () => {
    clearTimeout(timer)
    listeners.delete(check)
  }
  const check = () => {
    clearTimeout(timer)
    if (surfaces.size) return
    timer = setTimeout(() => {
      if (surfaces.size) return
      cancel()
      run()
    }, settleMs)
  }
  listeners.add(check)
  check()
  return cancel
}

/** Asks everything over the app to close, for a move the person made from outside it, such as a notification. */
export function closeSurfaces(): void {
  for (const entry of [...surfaces]) entry.close()
}
