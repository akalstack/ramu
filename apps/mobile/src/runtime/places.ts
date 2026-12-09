// The phone's places: Threads (with Hosts and Settings in its header), Needs you, Pull requests, Issues and More, which
// holds Routines and Artifacts. No React Native in here, so it is unit tested.
import { isWorkTab, type WorkTab } from '@ramu/shared/types/ui'

export type { WorkTab }

/** The desktop's Work page a link or the route names, or Threads when it names none or one this version does not have. */
export const workTabOf = (value: unknown): WorkTab => (typeof value === 'string' && isWorkTab(value) ? value : 'work')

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
