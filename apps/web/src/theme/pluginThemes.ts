import type { PluginTheme } from '@ramu/shared/plugins'
import { themeDigest } from '@ramu/shared/theme'
import { invoke, ramu } from '../ipc'
import { keepImportedPictures } from './backdrop'
import { adoptPluginThemes, pluginThemes, type PluginThemeEntry } from './themes'

/**
 * Reads the themes this window's host's plugins add and keeps their pictures here, as an imported theme's are. A host
 * that cannot answer leaves the last list in place.
 */
export async function refreshPluginThemes() {
  let found: PluginTheme[]
  try {
    found = await invoke('plugins.themes')
  } catch {
    return
  }
  const known = pluginThemes()
  const entries: PluginThemeEntry[] = []
  for (const { theme, images, pluginId, plugin } of found) {
    const digest = await themeDigest(theme)
    const same = known.find((entry) => entry.theme.id === theme.id && entry.digest === digest)
    entries.push(
      same
        ? { ...same, pluginId, plugin }
        : { theme: await keepImportedPictures(theme, images).catch(() => theme), pluginId, plugin, digest },
    )
  }
  adoptPluginThemes(entries)
}

/** Reads the plugins' themes at start and again whenever plugins change. */
export function installPluginThemes() {
  void refreshPluginThemes()
  return ramu.on('plugins:changed', () => void refreshPluginThemes())
}
