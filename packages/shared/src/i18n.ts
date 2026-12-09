import { indonesian } from './locales/id'

export type Language = 'en' | 'id'
export type LanguagePreference = 'system' | Language
/**
 * A place in a line, written the way each language writes it: "2nd" in English, the bare number where the translation
 * puts its own word around it ("urutan ke-{0}"). Queues share it so every place in line reads the same.
 */
export interface Ordinal {
  ordinal: number
}
export const ordinal = (position: number): Ordinal => ({ ordinal: position })
export type TranslationValues = Readonly<Record<string, string | number | boolean | null | undefined | Ordinal>>

/** "1st", "2nd", "11th": a place in line as English writes it. */
export function englishOrdinal(n: number): string {
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10]
  return `${n}${suffix ?? 'th'}`
}

/** Use the first supported OS preference; fall back to English for other languages. */
export function resolveLanguage(preference: LanguagePreference, systemLanguages: readonly string[]): Language {
  if (preference === 'en' || preference === 'id') return preference
  for (const locale of systemLanguages) {
    const language = locale.toLowerCase().replace(/_/g, '-').split('-')[0]
    if (language === 'id' || language === 'in') return 'id'
    if (language === 'en') return 'en'
  }
  return 'en'
}

export function translate(language: Language, source: string, values: TranslationValues = {}): string {
  return translateWith(language === 'id' ? indonesian : null, source, values)
}

/** Translates with one table of English source text to its translation; text the table lacks stays English. */
export function translateWith(
  table: Readonly<Record<string, string>> | null,
  source: string,
  values: TranslationValues = {},
): string {
  // Preserve intentional JSX spacing around adjacent icons and interpolated values.
  const key = source.trim()
  const copy =
    table && Object.hasOwn(table, key)
      ? source.slice(0, source.indexOf(key)) + table[key]! + source.slice(source.indexOf(key) + key.length)
      : source
  return copy.replace(/\{([\w]+)\}/g, (placeholder, name: string) => {
    if (!Object.hasOwn(values, name)) return placeholder
    const value = values[name]
    if (typeof value !== 'object' || value === null) return String(value)
    // English writes the suffix; a translation writes its own word around the number.
    return copy === source ? englishOrdinal(value.ordinal) : String(value.ordinal)
  })
}
