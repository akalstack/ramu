import { needsYouTabOf } from '@ramu/shared/needsYou'

const TAB_KEY = 'ramu.needs-you-tab'

/** Needs you's tabs. Running and finished threads are in Work, so a saved tab from Needs you opens the first one. */
export type NeedsYouTab = 'brief' | 'learned'

export const savedNeedsYouTab = (): NeedsYouTab =>
  needsYouTabOf(localStorage.getItem(TAB_KEY)) === 'learned' ? 'learned' : 'brief'
export const saveNeedsYouTab = (tab: NeedsYouTab) => localStorage.setItem(TAB_KEY, tab)
