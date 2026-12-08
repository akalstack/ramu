// The phone's places: Chat, Work (threads, hosts, and issues once a tracker is connected), Needs you, and More, which
// holds Settings, Pull requests, Routines and Artifacts. No React Native in here, so it is unit tested.
import { isWorkTab, type WorkTab } from '@ramu/shared/types/ui'

export type { WorkTab }

/** Work's own segments on the phone: its threads, its hosts' resources and disk, and issues. */
const PHONE_WORK_SEGMENTS = ['work', 'hosts', 'issues'] as const
export type WorkSegment = (typeof PHONE_WORK_SEGMENTS)[number]

/** Work's tab a link or the route names, or Threads when it names none or one this version does not have. */
export const workTabOf = (value: unknown): WorkTab => (typeof value === 'string' && isWorkTab(value) ? value : 'work')

/**
 * Work's segment the route names. Hosts is the phone's own, so it is none of the shared tabs; a tab the phone keeps
 * under More reads as Threads here.
 */
export const workSegmentOf = (value: unknown): WorkSegment =>
  value === 'hosts' ? 'hosts' : workTabOf(value) === 'issues' ? 'issues' : 'work'

/** Work's segments as drawn: Issues only once a tracker is connected, or while it is the one on screen. */
export const workSegmentsShown = (issuesAvailable: boolean, current: WorkSegment): WorkSegment[] =>
  PHONE_WORK_SEGMENTS.filter((segment) => segment !== 'issues' || issuesAvailable || current === 'issues')

/** Each Work segment's name, as an English copy key translated where it is drawn. */
export const WORK_SEGMENT_LABELS: Readonly<Record<WorkSegment, string>> = {
  work: 'Threads',
  hosts: 'Hosts',
  issues: 'Issues',
}

/** The pages under More, in its order, each with its route and its name as an English copy key. */
export const MORE_PAGES = [
  { key: 'settings', label: 'Settings', pathname: '/more/settings' },
  { key: 'pulls', label: 'Pull requests', pathname: '/more/pulls' },
  { key: 'routines', label: 'Routines', pathname: '/more/routines' },
  { key: 'docs', label: 'Artifacts', pathname: '/more/docs' },
] as const

/**
 * The route of one of the desktop's Work pages. Threads and Issues are Work's own; Pull requests, Routines and
 * Artifacts open under More (at /more/docs, the route's older name), so a link or notification naming them lands there.
 */
export function workHref(tab: WorkTab, params: Readonly<Record<string, string>> = {}) {
  if (tab === 'pulls') return { pathname: '/more/pulls' as const, params: { ...params } }
  if (tab === 'routines') return { pathname: '/more/routines' as const, params: { ...params } }
  if (tab === 'artifacts') return { pathname: '/more/docs' as const, params: { ...params } }
  return { pathname: '/work' as const, params: tab === 'work' ? { ...params } : { ...params, tab } }
}
