/** Marks the buttons that clear a list's filters, so one shortcut finds those on screen whichever page is open. */
export const CLEARS_FILTERS = { 'data-clears-filters': '' }

/** Clears every filter on screen: the open page's, and the thread list's beside it. */
export function clearFiltersOnScreen(root: ParentNode = document): void {
  const focused = document.activeElement
  // Found before any is pressed: clearing one takes its button away.
  const buttons = [...root.querySelectorAll<HTMLElement>('[data-clears-filters]')].filter((button) =>
    button.checkVisibility(),
  )
  for (const button of buttons) button.click()
  if (focused instanceof HTMLElement && focused.isConnected) focused.focus()
}
