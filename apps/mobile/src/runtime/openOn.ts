/** The device setting (kept in drafts) for what the app shows when it starts. */
export const OPEN_ON_KEY = 'open-on'

/**
 * What Ramu shows when it starts: the threads, or the tab or thread on screen when it last closed. Only 'last' is
 * saved; anything else, such as an empty value from when the app opened on Ramu's chat, means the threads.
 */
export type OpenOn = 'threads' | 'last'

export const openOnOf = (saved: string | undefined): OpenOn => (saved === 'last' ? 'last' : 'threads')

/** Where a launch with no link lands: "/" while it redirects, then the threads tab. */
export const isStartPath = (path: string) => path === '/' || path === '/work'

// Tabs, Settings and threads come back; sheets, first-run steps and pages opened over a thread do not, since they belong
// to a moment rather than a place. A place saved under its older route (/more/settings, /more/pulls) redirects.
const PLACE = /^\/(?:|work|needs-you|pulls|issues|settings|more(?:\/(?:settings|pulls|routines|docs))?|chat\/[^/]+)$/

/** The path to remember for the next start, or null for a screen that is not a place to come back to. */
export const placeToKeep = (path: string): string | null => (PLACE.test(path) ? path : null)

/**
 * Where the app goes once it has started, or null to stay on the threads. A saved "/" (Ramu's chat, which the app once
 * opened on) stays on the threads too. A link or notification that already opened
 * another screen wins, as does a phone with no host yet, which shows the first-run steps instead.
 */
export function placeToOpen(input: {
  openOn: OpenOn
  saved: string | null
  path: string
  hosts: number
}): string | null {
  if (input.openOn !== 'last' || !isStartPath(input.path) || !input.hosts || !input.saved) return null
  const place = placeToKeep(input.saved)
  return place && !isStartPath(place) ? place : null
}
