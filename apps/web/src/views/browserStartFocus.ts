/** After a menu or button has given the focus back. */
const SETTLED_MS = 50

/** Puts the caret in the address field for a new tab, unless the person is typing somewhere else or a dialog is open. */
export function focusAddress(field: () => HTMLInputElement | null) {
  setTimeout(() => {
    const active = document.activeElement
    if (active?.closest('input, textarea, [contenteditable="true"], [role="dialog"]')) return
    field()?.focus()
  }, SETTLED_MS)
}
