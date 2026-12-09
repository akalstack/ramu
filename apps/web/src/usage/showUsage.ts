import { rememberUsageTab } from './CostPage'

/** Opens Usage over the window, wherever the person is, on `tab` when given; the shell opens it on this event. */
export function showUsage(tab?: 'limits' | 'cost'): void {
  if (tab) rememberUsageTab(tab)
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'usage' }))
}
