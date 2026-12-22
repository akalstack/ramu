import { useSyncExternalStore } from 'react'
import {
  resolveLanguage,
  translate,
  type Language,
  type LanguagePreference,
  type TranslationValues,
} from '@ramu/shared/i18n'

let language: Language = resolveLanguage('system', navigator.languages)
let preference: LanguagePreference = 'system'
let systemLanguages: readonly string[] = navigator.languages
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const snapshot = () => language

export function configureLanguage(nextPreference: LanguagePreference, nextSystemLanguages = systemLanguages) {
  preference = nextPreference
  systemLanguages = nextSystemLanguages
  const next = resolveLanguage(preference, systemLanguages)
  document.documentElement.lang = next
  if (language === next) return
  language = next
  for (const listener of listeners) listener()
}

/** Subscribe without remounting editors, terminals, or active chats. */
export function useLanguage() {
  useSyncExternalStore(subscribe, snapshot)
  return language
}
export function currentLanguage() {
  return language
}
export function formatLocale() {
  return language === 'id' ? 'id-ID' : 'en-US'
}
/** A count as the reader writes it: "1,284" in English, "1.284" in Indonesian. Not for ids such as "#12345". */
export function formatCount(count: number) {
  return new Intl.NumberFormat(formatLocale()).format(count)
}
/** A count that must stay short: whole up to 9,999, then "108.6k" ("108,6 rb" in Indonesian). Pair it with the exact one. */
export function formatShortCount(count: number) {
  if (count < 10_000) return formatCount(count)
  return new Intl.NumberFormat(formatLocale(), { notation: 'compact', maximumFractionDigits: 1 })
    .format(count)
    .replace('K', 'k')
}
export function t(source: string, values?: TranslationValues) {
  return translate(language, source, values)
}
