import { useState } from 'react'
import { SECTION_SCOPES, type SettingScope } from '@ramu/shared/settingScopes'
import type { SettingsSection } from './settingsModel'

/** What a phone Settings page is mostly about. */
export const sectionScope = (section: SettingsSection): SettingScope => SECTION_SCOPES[section] ?? 'everywhere'

// The one host each every-host page was set to while the app runs: coming back to a page keeps the choice, and nothing
// is stored on the phone or the hosts.
const chosen = new Map<string, string>()

/** Lets a page opened about `host` show it: a different host picked there earlier would be shown instead. */
export function showHostOnPage(section: SettingsSection, host: string): void {
  if (chosen.get(section) !== host) chosen.delete(section)
}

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
