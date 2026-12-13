import { useState } from 'react'
import { SECTION_SCOPES, type SettingScope } from '@ramu/shared/settingScopes'
import type { SettingsMenuId } from '@ramu/shared/settingsMenu'
import type { SettingsSection } from './settingsModel'

/** What a phone Settings page is mostly about; the phone's Accounts and Providers pages are the desktop's Accounts. */
export const sectionScope = (section: SettingsSection): SettingScope =>
  SECTION_SCOPES[(section === 'account' || section === 'providers' ? 'accounts' : section) as SettingsMenuId] ??
  'everywhere'

// The one host each every-host page was set to while the app runs: coming back to a page keeps the choice, and nothing
// is stored on the phone or the hosts.
const chosen = new Map<string, string>()

/**
 * The one host an every-host page's changes go to, or undefined for every host, with the setter its chooser uses. A
 * host since forgotten, or a phone left with one host, reads as every host.
 */
export function usePageHost(
  section: SettingsSection | undefined,
  hosts: readonly { id: string }[],
): [string | undefined, (host: string | undefined) => void] {
  const [, setRevision] = useState(0)
  const id = section && chosen.get(section)
  const host =
    !!section && sectionScope(section) === 'everywhere' && hosts.length > 1 && hosts.some((entry) => entry.id === id)
      ? id
      : undefined
  const choose = (next: string | undefined) => {
    if (!section) return
    if (next) chosen.set(section, next)
    else chosen.delete(section)
    setRevision((value) => value + 1)
  }
  return [host, choose]
}
