import { deviceStorage } from '../deviceStorage'

/** Where this device keeps the Usage dialog's tab, period and filters. */
export const USAGE_VIEW_KEY = 'usage-view'

/**
 * Opens Usage over the window, wherever the person is, on `tab` when given; the shell opens it on this event. It keeps
 * to the stored view rather than the page, so callers anywhere in the app do not load the whole Usage page.
 */
export function showUsage(tab?: 'limits' | 'cost'): void {
  if (tab) {
    let saved: Record<string, unknown> = {}
    try {
      const parsed: unknown = JSON.parse(deviceStorage.getItem(USAGE_VIEW_KEY) ?? 'null')
      if (parsed && typeof parsed === 'object') saved = parsed as Record<string, unknown>
    } catch {
      // A broken saved view is replaced by the tab alone; the page fills in the rest.
    }
    deviceStorage.setItem(USAGE_VIEW_KEY, JSON.stringify({ ...saved, tab }))
  }
  window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'usage' }))
}
