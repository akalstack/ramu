// Esc on an open thread goes back to the list it was opened from, as ⌘[ does, when nothing else wanted the key.
import { useEffect, useRef, type RefObject } from 'react'

/** What Esc found when it was pressed, and whether anything on the page answered it. */
export interface EscapePress {
  key: string
  modified: boolean
  /** Focus was in a text field, the editor or a terminal, which use Esc themselves. */
  editing: boolean
  /** A dialog, menu, popover or sheet was open; Esc closes that first. */
  overlayOpen: boolean
  /** Something else handled the key: an approval's Deny, dictation, a find bar, a tray. */
  handled: boolean
}

/** Whether Esc leaves the open thread: a plain Esc that nothing else on the page claimed. */
export function escapeLeavesThread(press: EscapePress): boolean {
  return press.key === 'Escape' && !press.modified && !press.editing && !press.overlayOpen && !press.handled
}

const EDITING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], .monaco-editor, .xterm'
const OVERLAY =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"], [data-slot="dropdown-menu-content"], [data-slot="select-content"]'

/**
 * Listens for Esc while `active` and calls `leave` when it leaves the thread. The decision waits until every other
 * listener has run, so an approval card's Deny, dictation or a find bar keeps the key; whether focus was editing and an
 * overlay was open is read at the press, before Esc closes it.
 */
export function useEscapeLeavesThread(
  active: boolean,
  leave: () => void,
  /** A view whose own message box Esc leaves from too, as the New topic draft's does. */
  own?: RefObject<HTMLElement | null>,
) {
  const latest = useRef(leave)
  latest.current = leave
  useEffect(() => {
    if (!active) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      const focused = document.activeElement
      const press = {
        key: event.key,
        modified: event.metaKey || event.ctrlKey || event.altKey || event.shiftKey,
        editing: !!focused?.closest(EDITING) && !own?.current?.contains(focused),
        overlayOpen: !!document.querySelector(OVERLAY),
      }
      setTimeout(() => {
        if (escapeLeavesThread({ ...press, handled: event.defaultPrevented })) latest.current()
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, own])
}
