import type { BrowserWindow } from 'electron'

/** Long enough that a glance at another app, or a dialog of the system, changes nothing. */
const SETTLE_MS = 1000

/**
 * Whether a window has been left for another app or window, told to `changed` when that turns. The page can't tell by
 * itself: a page open in Ramu's browser takes its focus while the person is still in the window.
 */
export function watchWindowInUse(win: Pick<BrowserWindow, 'on'>, changed: () => void): () => boolean {
  let left = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const set = (next: boolean) => {
    if (left === next) return
    left = next
    changed()
  }
  win.on('blur', () => {
    clearTimeout(timer)
    timer = setTimeout(() => set(true), SETTLE_MS)
    timer.unref?.()
  })
  win.on('focus', () => {
    clearTimeout(timer)
    set(false)
  })
  return () => left
}
