// The phone's places, as the desktop has them: Ramu, Work (with its tabs), Needs you and Settings. No React Native in
// here, so it is unit tested.
import { isWorkTab, WORK_TABS, workTabsShown, type WorkTab } from '@ramu/shared/types/ui'

export { WORK_TABS, workTabsShown, type WorkTab }

/** Work's tab a link or the route names, or Threads when it names none or one this version does not have. */
export const workTabOf = (value: unknown): WorkTab => (typeof value === 'string' && isWorkTab(value) ? value : 'work')

/** Each Work tab's name, as an English copy key translated where it is drawn, in the desktop's words. */
export const WORK_TAB_LABELS: Readonly<Record<WorkTab, string>> = {
  work: 'Threads',
  routines: 'Routines',
  issues: 'Issues',
  pulls: 'Pull requests',
  artifacts: 'Artifacts',
}

/** The route of a Work tab; Threads is Work's own page. */
export const workHref = (tab: WorkTab, params: Readonly<Record<string, string>> = {}) => ({
  pathname: '/work' as const,
  params: tab === 'work' ? { ...params } : { ...params, tab },
})
