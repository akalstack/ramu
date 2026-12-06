/** Opens the Usage section, wherever the person is; the shell moves there on this event. */
export function showUsage(): void {
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'usage' }))
}
