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

/**
 * A plugin language the phone shows in place of English. It is kept for the whole app rather than passed to every call,
 * since a plugin language is chosen once per device; the desktop keeps its own and never sets this.
 */
let englishOverlay: Readonly<Record<string, string>> | null = null
export function setEnglishOverlay(table: Readonly<Record<string, string>> | null) {
  englishOverlay = table
}

export function translate(language: Language, source: string, values: TranslationValues = {}): string {
  return translateWith(language === 'id' ? indonesian : englishOverlay, source, values)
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

/** A language a plugin adds: lowercase letters with an optional region or script, such as `fr`, `pt-BR` or `zh-Hant`. */
export const LANGUAGE_PACK_CODE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/
/** The largest translation file read, well above a full translation of every string. */
export const LANGUAGE_PACK_MAX_BYTES = 2 * 1024 * 1024

const placeholders = (text: string) => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!))].sort()

/**
 * Reads a translation file: a flat map from Ramu's English text to the translation, as Ramu's own locales are. Only
 * entries for text Ramu shows (every string it translates to Indonesian) whose `{placeholders}` match are kept; each
 * other entry is named as a problem.
 */
export function readLanguagePack(raw: unknown): { strings: Record<string, string>; problems: string[] } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    return { strings: {}, problems: ['A translation file must be one object of English text to its translation.'] }
  const strings: Record<string, string> = {}
  const unknown: string[] = []
  const problems: string[] = []
  for (const [source, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!Object.hasOwn(indonesian, source)) unknown.push(source)
    else if (typeof value !== 'string' || !value.trim() || value.length > 4000)
      problems.push(`"${source.slice(0, 80)}" needs a translation of up to 4000 characters.`)
    else if (placeholders(source).join() !== placeholders(value).join())
      problems.push(
        `"${source.slice(0, 80)}" must keep its placeholders: ${
          placeholders(source)
            .map((name) => `{${name}}`)
            .join(', ') || 'none'
        }.`,
      )
    else strings[source] = value
  }
  if (unknown.length)
    problems.push(
      `${unknown.length} ${unknown.length === 1 ? 'entry is' : 'entries are'} not text Ramu shows, such as "${unknown[0]!.slice(0, 80)}".`,
    )
  return { strings, problems }
}
