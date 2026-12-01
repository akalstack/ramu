/** What a press tells us, apart from the page it happened on. */
export interface Press {
  button: number
  shiftKey: boolean
  /** A control that works on the selection (Quote, a search field's clear button) prevents the press's default to keep it. */
  defaultPrevented: boolean
  /** The computed `user-select` of what was pressed. */
  userSelect: string
  /** Pressed inside a field or editor, which keeps its own selection. */
  editable: boolean
}

/**
 * Whether a press should clear the text selected elsewhere. The app's chrome is not selectable, and the browser leaves
 * a selection alone when the press lands on something unselectable, so text marked in a reply stayed marked while
 * the person clicked around the sidebar and toolbars. A plain press there now clears it, as a press on text does.
 */
export function dismissesSelection(press: Press): boolean {
  if (press.button !== 0 || press.shiftKey || press.defaultPrevented || press.editable) return false
  return press.userSelect === 'none'
}

export function installSelectionDismiss(): void {
  // In the bubble phase at the document, after the pressed control has had its say about keeping the selection.
  document.addEventListener('mousedown', (event) => {
    const selection = document.getSelection()
    if (!selection || selection.isCollapsed) return
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    const pressed = dismissesSelection({
      button: event.button,
      shiftKey: event.shiftKey,
      defaultPrevented: event.defaultPrevented,
      userSelect: getComputedStyle(target).userSelect,
      editable: !!target.closest('input, textarea, [contenteditable=""], [contenteditable="true"], .monaco-editor'),
    })
    if (pressed) selection.removeAllRanges()
  })
}
