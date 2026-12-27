/** Whether a key press belongs to a field being typed in or an open menu, which a page's own keys leave alone. */
export const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || !!target.closest('input, textarea, select, [role="combobox"], [role="menu"]'))
