import type { PluginLanguage } from '@ramu/shared/plugins'

/** The device setting (kept in drafts) naming the plugin language chosen in Appearance; empty for English or Indonesian. */
export const LANGUAGE_PACK_KEY = 'language-pack'

/**
 * The text the phone shows for the chosen language once the hosts have answered: the offered pack, which may carry newer
 * text than the kept copy, or null for English, also while no reachable host offers it any longer (it stays chosen, as
 * on the desktop, and comes back with its plugin). `undefined` keeps the copy as it is, while no host has answered yet.
 */
export function packToKeep(
  chosen: string,
  offered: readonly PluginLanguage[] | null,
): PluginLanguage | null | undefined {
  if (!chosen) return null
  if (!offered) return undefined
  return offered.find((pack) => pack.code === chosen) ?? null
}

/** A language's name in itself, such as Français for fr; the code when the system has no name for it. */
export function languageName(code: string) {
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)
    return name ? name.charAt(0).toLocaleUpperCase(code) + name.slice(1) : code
  } catch {
    return code
  }
}
