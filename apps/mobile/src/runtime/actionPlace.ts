import type { ActionPlace } from '@ramu/shared/types'

export type ThreadViewer = 'browser' | 'computer' | 'device'

/** Where a `request_action` button takes the person on the phone, decided before anything opens. */
export type ActionPlaceStep =
  | { kind: 'link'; url: string }
  | { kind: 'settings'; section: string | null }
  /** The thread on screen opens its own viewer. */
  | { kind: 'viewer'; viewer: ThreadViewer; tabId?: string }
  /** Away from the thread (Needs you), the thread opens with that viewer up. */
  | { kind: 'thread'; viewer: ThreadViewer; tabId?: string }
  | { kind: 'unavailable'; reason: string }

/**
 * The step for a place. `viewerHere` is whether the thread's viewers are on screen; `threadReachable` whether the thread
 * can be opened from here; `knownSection` whether a Settings section id exists on this phone.
 */
export function actionPlaceStep(
  place: ActionPlace,
  where: { viewerHere: boolean; threadReachable: boolean; knownSection(id: string): boolean },
): ActionPlaceStep {
  if (place.kind === 'url') {
    // The host only sends https pages; anything else would hand the system an app link the agent chose.
    if (!/^https:\/\//i.test(place.url)) return { kind: 'unavailable', reason: 'This link cannot be opened.' }
    return { kind: 'link', url: place.url }
  }
  if (place.kind === 'settings')
    return { kind: 'settings', section: place.section && where.knownSection(place.section) ? place.section : null }
  const tab = place.kind === 'browser' && place.tabId ? { tabId: place.tabId } : {}
  if (where.viewerHere) return { kind: 'viewer', viewer: place.kind, ...tab }
  if (where.threadReachable) return { kind: 'thread', viewer: place.kind, ...tab }
  return { kind: 'unavailable', reason: 'Open this thread to continue.' }
}

/**
 * Whether the step must wait for a sheet holding the button to close first. iOS presents nothing over an open sheet,
 * so a viewer asked for from inside one never appeared; a page of Settings or a thread pushed under it stays hidden.
 * The system browser opens over anything.
 */
export const stepLeavesSheet = (step: ActionPlaceStep) => step.kind !== 'link' && step.kind !== 'unavailable'

const VIEWERS = new Set<string>(['browser', 'computer', 'device'])

/** A viewer named in a thread link (`view=browser`), so a thread opened from Needs you comes up with it. */
export const threadViewerParam = (value: string | undefined): ThreadViewer | null =>
  value && VIEWERS.has(value) ? (value as ThreadViewer) : null
