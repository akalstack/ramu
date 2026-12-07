/** The device setting (kept in drafts) for what the app shows when it starts. */
export const OPEN_ON_KEY = 'open-on'

/** What Ramu shows when it starts: Ramu's chat, or the tab or thread on screen when it last closed. */
export type OpenOn = 'ramu' | 'last'

export const openOnOf = (saved: string | undefined): OpenOn => (saved === 'last' ? 'last' : 'ramu')

// Tabs and threads come back; sheets, first-run steps and pages opened over a thread do not, since they belong to a
// moment rather than a place.
const PLACE = /^\/(?:|work|needs-you|more(?:\/(?:settings|pulls|routines|docs))?|chat\/[^/]+)$/

/** The path to remember for the next start, or null for a screen that is not a place to come back to. */
export const placeToKeep = (path: string): string | null => (PLACE.test(path) ? path : null)

/**
 * Where the app goes once it has started, or null to stay on Ramu's chat. A link or notification that already opened
 * another screen wins, as does a phone with no host yet, which shows the first-run steps instead.
 */
export function placeToOpen(input: {
  openOn: OpenOn
  saved: string | null
  path: string
  hosts: number
}): string | null {
  if (input.openOn !== 'last' || input.path !== '/' || !input.hosts || !input.saved) return null
  const place = placeToKeep(input.saved)
  return place === '/' ? null : place
}
