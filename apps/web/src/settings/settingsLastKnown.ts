import { LAST_KNOWN_LIMIT, parseLastKnownEntry, type LastKnownSettings } from '@ramu/shared/settingScopes'
import type { SettingsSnapshot } from '@ramu/shared/settingsCompatibility'
import { deviceStorage } from '../deviceStorage'

/**
 * Each linked host's settings as this device last read them, with when, so Settings set to a host that is offline shows
 * what it last held and can queue changes for it. Kept in device storage, which every window of the desktop shares and
 * loads when it opens, so each host has a key of its own and only what the page shows is kept.
 */
const PREFIX = 'ramu.settings.lastKnown.'

/** Remembers what `host` reported now. This device's own host is always reachable and is not kept. */
export function rememberHostSettings(host: string, snapshot: SettingsSnapshot, at = Date.now()) {
  if (!host) return
  // An agent's marks lead to its thread, which cannot open while the host is away. The model catalogs stay, so the
  // Models page still offers the host's last-known models to pick while it is offline.
  const { agentMarks: _marks, ...kept } = snapshot
  deviceStorage.setItem(PREFIX + host, JSON.stringify({ at, value: kept }))
  const stored = deviceStorage.keys(PREFIX)
  if (stored.length <= LAST_KNOWN_LIMIT) return
  const oldest = stored
    .map((key) => ({ key, at: parseLastKnownEntry(deviceStorage.getItem(key))?.at ?? 0 }))
    .sort((a, b) => a.at - b.at)
  for (const { key } of oldest.slice(0, stored.length - LAST_KNOWN_LIMIT)) deviceStorage.removeItem(key)
}

/** What `host` last reported on this device, and when; undefined for a host never read here. */
export const lastKnownHostSettings = (host: string): LastKnownSettings<SettingsSnapshot> | undefined =>
  host ? parseLastKnownEntry<SettingsSnapshot>(deviceStorage.getItem(PREFIX + host)) : undefined
