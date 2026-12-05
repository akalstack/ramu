const OPEN_ON_KEY = 'ramu.open-on'

/** What Ramu shows when it starts: Ramu's chat, or the page and thread on screen when it last closed. */
export type OpenOn = 'ramu' | 'last'

/** Kept on this device: where a window starts is about the person at this screen, not the host. */
export const openOn = (): OpenOn => (localStorage.getItem(OPEN_ON_KEY) === 'last' ? 'last' : 'ramu')

export function setOpenOn(value: OpenOn) {
  if (value === 'last') localStorage.setItem(OPEN_ON_KEY, value)
  else localStorage.removeItem(OPEN_ON_KEY)
}
