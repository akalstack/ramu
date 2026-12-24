import { sectionScope, showHostOnPage } from './settingsPageHost'
import type { SettingsSection } from './settingsModel'

/**
 * Readies Settings for a link about one host and returns the page to push. Settings shows the host the phone has
 * selected, which need not be the one the thread, card or artifact with the link is on.
 */
export function hostSettingsLink(
  store: { selected: string; select(id: string): void },
  host: string,
  section: string,
  target?: string,
) {
  if (store.selected !== host) store.select(host)
  if (sectionScope(section as SettingsSection) === 'everywhere') showHostOnPage(section as SettingsSection, host)
  return { pathname: '/settings/[section]' as const, params: target ? { section, target } : { section } }
}
