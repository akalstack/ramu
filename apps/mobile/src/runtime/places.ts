// The phone's places: Threads (with the hosts), Needs you, Pull requests, Issues and More, which holds Routines and
// Artifacts. Settings opens from the Threads header. No React Native in here, so it is unit tested.
import { isWorkTab, type WorkTab } from '@ramu/shared/types/ui'

export type { WorkTab }

/** The Threads tab's own segments on the phone: its threads, and its hosts' resources and disk. */
const PHONE_WORK_SEGMENTS = ['work', 'hosts'] as const
export type WorkSegment = (typeof PHONE_WORK_SEGMENTS)[number]

/** The desktop's Work page a link or the route names, or Threads when it names none or one this version does not have. */
export const workTabOf = (value: unknown): WorkTab => (typeof value === 'string' && isWorkTab(value) ? value : 'work')

/** The Threads tab's segment the route names. Hosts is the phone's own, so it is none of the shared tabs. */
export const workSegmentOf = (value: unknown): WorkSegment => (value === 'hosts' ? 'hosts' : 'work')

/** The Threads tab's segments, in order, each with its name as an English copy key translated where it is drawn. */
export const WORK_SEGMENTS: readonly { key: WorkSegment; label: string }[] = PHONE_WORK_SEGMENTS.map((key) => ({
  key,
  label: key === 'work' ? 'Threads' : 'Hosts',
}))

/** The pages under More, in its order, each with its route and its name as an English copy key. */
export const MORE_PAGES = [
  { key: 'routines', label: 'Routines', pathname: '/more/routines' },
  { key: 'docs', label: 'Artifacts', pathname: '/more/docs' },
] as const

/**
 * The route of one of the desktop's Work pages. Threads open on the Threads tab, Pull requests and Issues on their own
 * tabs, and Routines and Artifacts under More (at /more/docs, the route's older name), so a link or notification naming
 * one lands there.
 */
export function workHref(tab: WorkTab, params: Readonly<Record<string, string>> = {}) {
  if (tab === 'pulls') return { pathname: '/pulls' as const, params: { ...params } }
  if (tab === 'issues') return { pathname: '/issues' as const, params: { ...params } }
  if (tab === 'routines') return { pathname: '/more/routines' as const, params: { ...params } }
  if (tab === 'artifacts') return { pathname: '/more/docs' as const, params: { ...params } }
  return { pathname: '/work' as const, params: { ...params } }
}
