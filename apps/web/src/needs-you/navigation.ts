const TAB_KEY = 'ramu.needs-you-tab'

/** Needs you's tabs. Running and finished threads are in Work; any older saved tab opens Waiting. */
export type NeedsYouTab = 'waiting' | 'later' | 'learned'

export const needsYouTab = (value: unknown): NeedsYouTab =>
  value === 'later' || value === 'learned' ? value : 'waiting'
export const savedNeedsYouTab = (): NeedsYouTab => needsYouTab(localStorage.getItem(TAB_KEY))
export const saveNeedsYouTab = (tab: NeedsYouTab) => localStorage.setItem(TAB_KEY, tab)
