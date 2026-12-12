// The phone's places: Threads (with the host switcher in its title), Needs you, Pull requests, Issues and More, which
// holds Notifications, Routines, Artifacts, Usage and limits, and Settings. No React Native in here, so it is unit tested.
import { isWorkTab, type WorkTab } from '@ramu/shared/types/ui'

export type { WorkTab }

/** The desktop's Work page a link or the route names, or Threads when it names none or one this version does not have. */
export const workTabOf = (value: unknown): WorkTab => (typeof value === 'string' && isWorkTab(value) ? value : 'work')

/**
 * The pages under More, in its order, each with its route and its name as an English copy key. Usage and limits,
 * Resources, Customize and Settings open over the tabs, as they do from a link.
 */
export const MORE_PAGES = [
  { key: 'notifications', label: 'Notifications', pathname: '/more/notifications' },
  { key: 'routines', label: 'Routines', pathname: '/more/routines' },
  { key: 'docs', label: 'Artifacts', pathname: '/more/docs' },
  { key: 'usage', label: 'Usage and limits', pathname: '/usage' },
  { key: 'resources', label: 'Resources', pathname: '/resources' },
  { key: 'customize', label: 'Customize', pathname: '/customize' },
] as const

/** More's last row, apart from its places. */
export const MORE_SETTINGS = { key: 'settings', label: 'Settings', pathname: '/settings' } as const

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

/**
 * The places Search opens by name, as the desktop's ⌘K runs its actions: the tabs, every page under More, Settings and
 * the screens a person otherwise reaches only through a menu.
 */
export const SEARCH_PLACES = [
  { key: 'new', label: 'New thread', pathname: '/new' },
  { key: 'needs-you', label: 'Needs you', pathname: '/needs-you' },
  { key: 'pulls', label: 'Pull requests', pathname: '/pulls' },
  { key: 'issues', label: 'Issues', pathname: '/issues' },
  ...MORE_PAGES,
  { key: 'memory', label: 'Memory', pathname: '/memory' },
  { key: 'devices', label: 'Devices', pathname: '/devices' },
  { key: 'archived', label: 'Archived chats and threads', pathname: '/archived' },
  MORE_SETTINGS,
] as const
