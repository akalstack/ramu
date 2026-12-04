import { inboxTabOf } from '@ramu/shared/hostInbox'

const TAB_KEY = 'ramu.inbox-tab'

/** Needs you's tabs. Running and finished threads are in Work, so a saved tab from the Inbox opens the first one. */
export type NeedsYouTab = 'brief' | 'learned'

export const savedNeedsYouTab = (): NeedsYouTab =>
  inboxTabOf(localStorage.getItem(TAB_KEY)) === 'learned' ? 'learned' : 'brief'
export const saveNeedsYouTab = (tab: NeedsYouTab) => localStorage.setItem(TAB_KEY, tab)
