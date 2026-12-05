import { useSyncExternalStore } from 'react'
import {
  resolveLanguage,
  translate,
  translateWith,
  type Language,
  type LanguagePreference,
  type TranslationValues,
} from '@ramu/shared/i18n'
import type { PluginLanguage } from '@ramu/shared/plugins'

let language: Language = resolveLanguage('system', navigator.languages)
let preference: LanguagePreference = 'system'
let systemLanguages: readonly string[] = navigator.languages
/** The plugin language chosen, by its code, and the languages the host's plugins offer now. */
let packPreference: string | null = null
let packs: readonly PluginLanguage[] = []
/** The chosen plugin language while a plugin offers it; null uses `language`. */
let pack: PluginLanguage | null = null
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
// The offered languages count too, so Appearance lists a plugin's language as soon as it is installed.
const snapshot = () => `${language}:${pack?.code ?? ''}:${packs.map((entry) => entry.code).join()}`

function apply(changed = false) {
  const nextPack = (packPreference && packs.find((entry) => entry.code === packPreference)) || null
  // A plugin language falls back to English, not to Indonesian, for text it does not translate.
  const next = nextPack ? 'en' : resolveLanguage(preference, systemLanguages)
  document.documentElement.lang = nextPack?.code ?? next
  if (!changed && language === next && pack === nextPack) return
  language = next
  pack = nextPack
  for (const listener of listeners) listener()
}

export function configureLanguage(
  nextPreference: LanguagePreference,
  nextSystemLanguages = systemLanguages,
  nextPack: string | null = packPreference,
) {
  preference = nextPreference
  systemLanguages = nextSystemLanguages
  packPreference = nextPack
  apply()
}

/** Takes the languages the host's plugins offer now; a chosen one that is gone leaves the language setting in charge. */
export function setLanguagePacks(next: readonly PluginLanguage[]) {
  packs = next
  apply(true)
}

/** The languages the host's plugins offer, to choose in Appearance. */
export const languagePacks = () => packs

/** Subscribe without remounting editors, terminals, or active chats. */
export function useLanguage() {
  useSyncExternalStore(subscribe, snapshot)
  return language
}
export function currentLanguage() {
  return language
}
export function formatLocale() {
  if (pack) return pack.code
  return language === 'id' ? 'id-ID' : 'en-US'
}
export function t(source: string, values?: TranslationValues) {
  return pack ? translateWith(pack.strings, source, values) : translate(language, source, values)
}
