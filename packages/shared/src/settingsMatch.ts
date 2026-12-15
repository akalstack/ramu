// The one matcher behind Settings search: desktop, phone, the command menu and the agent's settings_find. A title beats
// the words filed under a row, which beat its help text; words may come in any order, and a word nothing knows is read
// as a typo.
import { SETTINGS_OPTIONAL_WORDS, SETTINGS_SYNONYMS } from '@ramu/shared/settingsSynonyms'

export interface SettingsMatchFields {
  /** The title as shown, then any other name it goes by, such as the English one. Highlights point into the first. */
  titles: readonly string[]
  /** Search words filed under the row: keywords, its choices, its setting path. */
  words?: string
  /** Sentences the row shows, the one on screen first. */
  help?: readonly string[]
  /** The name of the page it is on, as shown and in English. */
  page?: readonly string[]
}

export interface SettingsMatch<T> {
  item: T
  /** Indexes into the shown title of the characters that matched. */
  hits: number[]
  /** Where the title does not show why the row matched but its help does: the part of it that matched. */
  excerpt?: { text: string; hits: number[] }
}

interface Word {
  text: string
  stem: string
  /** Index in the original string of each character of `text`. */
  at: number[]
}

/** Everything a row can be found by besides its title: its search words and the names of its choices. */
export const settingsWords = (words: string | undefined, options: readonly { label: string }[] = []) =>
  [words ?? '', ...options.map((option) => option.label).filter((label) => /\p{L}{3}/u.test(label))].join(' ')

const WORD = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\p{M}'’]/gu, '')

/** Plurals and "-ing" forms read as the same word, on both sides. */
const stem = (word: string) =>
  word.length > 5 && word.endsWith('ing')
    ? word.slice(0, -3)
    : word.length > 3 && word.endsWith('s') && !word.endsWith('ss')
      ? word.slice(0, -1)
      : word

function wordsOf(text: string): Word[] {
  return [...text.matchAll(WORD)].map((match) => {
    let folded = ''
    const at: number[] = []
    let index = match.index
    for (const char of match[0]) {
      for (const out of fold(char)) {
        folded += out
        at.push(index)
      }
      index += char.length
    }
    return { text: folded, stem: stem(folded), at }
  })
}

/** Adjacent words written as one, so "autoupdate" and "signin" are found. */
const joined = (words: Word[]): Word[] =>
  words.slice(1).map((next, i) => {
    const text = words[i]!.text + next.text
    return { text, stem: stem(text), at: [...words[i]!.at, ...next.at] }
  })

const withJoined = (text: string) => {
  const words = wordsOf(text)
  return [...words, ...joined(words)]
}

interface Found {
  quality: number
  at: number[]
}

/** How well one typed word matches the best of `words`: whole, its start, or inside it. */
function direct(token: Word, words: readonly Word[]): Found | null {
  let best: Found | null = null
  for (const word of words) {
    let quality = 0
    let from = 0
    let length = 0
    if (word.text === token.text || word.stem === token.stem) [quality, length] = [1, word.at.length]
    else if (word.text.startsWith(token.text)) [quality, length] = [0.8, token.text.length]
    else if (token.text.length >= 4 && word.text.includes(token.text))
      [quality, from, length] = [0.45, word.text.indexOf(token.text), token.text.length]
    if (quality && (!best || quality > best.quality)) best = { quality, at: word.at.slice(from, from + length) }
  }
  return best
}

/** Edits to turn one word into another, a swap of neighbours counting once. */
function distance(a: string, b: string): number {
  let before: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(previous[j]! + 1, row[j - 1]! + 1, previous[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1)
      row.push(cost)
    }
    before = previous
    previous = row
  }
  return previous[b.length]!
}

/**
 * The word a misspelling meant: the closest of `vocabulary` (word, then how often it appears), a whole word before the
 * start of a longer one. Short words are left alone, since one edit turns them into another word.
 */
function meant(token: string, vocabulary: ReadonlyMap<string, number>): string | null {
  if (token.length < 4) return null
  const allowed = token.length >= 9 ? 2 : 1
  let best: { word: string; edits: number; start: boolean; count: number } | null = null
  for (const [word, count] of vocabulary) {
    if (word[0] !== token[0]) continue
    let edits = distance(token, word)
    let start = false
    if (token.length >= 5 && word.length > token.length) {
      const begun = distance(token, word.slice(0, token.length))
      if (begun < edits) [edits, start] = [begun, true]
    }
    if (edits > allowed) continue
    const better = !best || edits - best.edits || Number(start) - Number(best.start) || best.count - count
    if (better === true || better < 0) best = { word: start ? word.slice(0, token.length) : word, edits, start, count }
  }
  return best?.word ?? null
}

/** One thing the person asked for: a word, or a phrase Settings names differently. */
interface Term {
  /** The words as typed; several when they are a known phrase. */
  typed: Word[]
  /** What Settings calls it. */
  instead: Word[][]
  optional: boolean
}

const SYNONYMS = SETTINGS_SYNONYMS.map(([phrases, instead]) => ({
  phrases: phrases.map(wordsOf),
  instead: instead.map(wordsOf),
}))
const OPTIONAL = new Set(SETTINGS_OPTIONAL_WORDS.flatMap((word) => wordsOf(word).map((entry) => entry.text)))

function termsOf(query: Word[]): Term[] {
  const terms: Term[] = []
  for (let i = 0; i < query.length;) {
    let length = 0
    let instead: Word[][] = []
    for (const synonym of SYNONYMS)
      for (const phrase of synonym.phrases) {
        const same = phrase.every((word, j) => query[i + j]?.stem === word.stem)
        if (!same || phrase.length < length) continue
        if (phrase.length > length) instead = []
        length = phrase.length
        instead = [...instead, ...synonym.instead]
      }
    const typed = query.slice(i, i + Math.max(length, 1))
    terms.push({ typed, instead, optional: !length && OPTIONAL.has(typed[0]!.text) })
    i += typed.length
  }
  // A query of filler words alone ("on", "how to") means those words.
  return terms.every((term) => term.optional) ? terms.map((term) => ({ ...term, optional: false })) : terms
}

interface Prepared {
  titles: Word[][]
  words: Word[]
  help: Word[][]
  page: Word[]
}

const prepare = (fields: SettingsMatchFields): Prepared => ({
  titles: fields.titles.map(withJoined),
  words: withJoined(fields.words ?? ''),
  help: (fields.help ?? []).map(wordsOf),
  page: (fields.page ?? []).flatMap(withJoined),
})

const WEIGHT = { title: 100, words: 40, page: 25, help: 15 }
/** A synonym counts for less than the person's own word. */
const SYNONYM = 0.6

interface TermMatch {
  score: number
  /** Matched by a name, a filed word or the page, not only by a sentence or the middle of a word. */
  strong: boolean
  title: number[]
  help: number[]
}

/** Every word of a phrase, in one field. */
function phrase(words: readonly Word[], field: readonly Word[]): Found | null {
  let quality = 1
  const at: number[] = []
  for (const word of words) {
    const found = direct(word, field)
    if (!found) return null
    quality = Math.min(quality, found.quality)
    at.push(...found.at)
  }
  return { quality, at }
}

function matchTerm(term: Term, entry: Prepared): TermMatch | null {
  let score = 0
  let strong = false
  const title: number[] = []
  const help: number[] = []
  const take = (found: Found | null, weight: number, at?: number[], sentence?: boolean) => {
    if (!found) return
    at?.push(...found.at)
    score = Math.max(score, found.quality * weight)
    if (!sentence && found.quality > 0.45 * SYNONYM) strong = true
  }
  const attempts: [Word[], number][] = [
    [term.typed, 1],
    ...term.instead.map((words): [Word[], number] => [words, SYNONYM]),
  ]
  for (const [words, share] of attempts) {
    entry.titles.forEach((field, i) => take(phrase(words, field), WEIGHT.title * share, i === 0 ? title : undefined))
    take(phrase(words, entry.words), WEIGHT.words * share)
    take(phrase(words, entry.page), WEIGHT.page * share)
    entry.help.forEach((field, i) => {
      const found = phrase(words, field)
      // The middle of a word in a sentence is chance, not meaning.
      if (found && found.quality > 0.45) take(found, WEIGHT.help * share, i === 0 ? help : undefined, true)
    })
  }
  return score ? { score, strong, title, help } : null
}

const plain = (words: readonly Word[]) => words.map((word) => word.text).join(' ')
const stems = (words: readonly Word[]) => words.map((word) => word.stem).join(' ')

/**
 * The whole query read as a name: the title itself, how it starts, or a run inside it. A page's name, or what Settings
 * calls it, leads with that page's rows over titles elsewhere that only start with it.
 */
function phraseBonus(query: string, pageNames: ReadonlySet<string>, fields: SettingsMatchFields): number {
  let bonus = 0
  for (const title of fields.titles) {
    const name = plain(wordsOf(title))
    if (name === query) bonus = Math.max(bonus, 1000)
    else if (name.startsWith(query)) bonus = Math.max(bonus, 600)
    else if (` ${name}`.includes(` ${query}`)) bonus = Math.max(bonus, 300)
  }
  if (fields.page?.some((page) => pageNames.has(stems(wordsOf(page))))) bonus += 650
  return bonus
}

const EXCERPT = 72

/** The part of a sentence around its first match, cut at spaces. */
function excerptOf(text: string, hits: number[]) {
  const first = Math.min(...hits)
  const space = text.lastIndexOf(' ', Math.max(0, first - EXCERPT / 3))
  const from = first < EXCERPT / 2 || space < 0 ? 0 : space + 1
  const cut = text.length > from + EXCERPT ? text.lastIndexOf(' ', from + EXCERPT) : -1
  const to = cut > first ? cut : text.length
  const lead = from ? '…' : ''
  return {
    text: `${lead}${text.slice(from, to)}${to < text.length ? '…' : ''}`,
    hits: hits.filter((i) => i >= from && i < to).map((i) => i - from + lead.length),
  }
}

/**
 * The items every word of `query` finds, best first; equal scores keep the order given. A long query no item answers in
 * full may miss one word. Items found only by their help or the middle of a word fill in where few others match.
 */
export function matchSettings<T>(
  query: string,
  items: readonly T[],
  fieldsOf: (item: T) => SettingsMatchFields,
): SettingsMatch<T>[] {
  const typed = wordsOf(query)
  if (!typed.length) return []
  const entries = items.map((item) => {
    const fields = fieldsOf(item)
    return { item, fields, prepared: prepare(fields) }
  })
  // Only a word nothing holds is taken for a typo, so a word spelled right never drags in its neighbours.
  const known = (token: Word) =>
    entries.some(({ prepared }) =>
      [...prepared.titles, prepared.words, prepared.page, ...prepared.help].some((field) => direct(token, field)),
    )
  let vocabulary: Map<string, number> | undefined
  const corrected = typed.map((token) => {
    if (known(token) || OPTIONAL.has(token.text)) return token
    if (!vocabulary) {
      vocabulary = new Map()
      const named = entries.flatMap(({ prepared }) => [...prepared.titles, prepared.words, prepared.page]).flat()
      for (const { text } of [...named, ...SYNONYMS.flatMap((synonym) => synonym.phrases.flat())])
        vocabulary.set(text, (vocabulary.get(text) ?? 0) + 1)
    }
    const word = meant(token.text, vocabulary)
    return word ? wordsOf(word)[0]! : token
  })
  const terms = termsOf(corrected)
  const whole = plain(corrected)
  const pageNames = new Set([stems(corrected), ...(terms.length === 1 ? terms[0]!.instead.map(stems) : [])])
  const required = terms.filter((term) => !term.optional).length
  const scored = entries.flatMap(({ item, fields, prepared }, order) => {
    const found = terms.map((term) => ({ term, match: matchTerm(term, prepared) }))
    const missing = found.filter(({ term, match }) => !term.optional && !match).length
    if (missing > (required >= 3 ? 1 : 0)) return []
    let score = phraseBonus(whole, pageNames, fields)
    let strong = true
    const title: number[] = []
    const help: number[] = []
    for (const { term, match } of found) {
      if (!match) continue
      // A filler word ranks a row only where its name says it.
      score += term.optional ? (match.title.length ? match.score * 0.2 : 0) : match.score
      strong &&= term.optional || match.strong
      title.push(...match.title)
      help.push(...match.help)
    }
    // Between equals, the name with less besides what was typed.
    const shown = fields.titles[0]!
    score += (10 * new Set(title).size) / shown.length
    const hits = [...new Set(title)].sort((a, b) => a - b)
    const excerpt = !hits.length && help.length ? excerptOf(fields.help![0]!, help) : undefined
    return [{ item, hits, ...(excerpt ? { excerpt } : {}), score, strong, missing, order }]
  })
  const complete = scored.filter((hit) => !hit.missing)
  const answers = complete.length ? complete : scored
  const enough = answers.filter((hit) => hit.strong).length >= 3
  return answers
    .filter((hit) => hit.strong || !enough)
    .sort((a, b) => Number(b.strong) - Number(a.strong) || b.score - a.score || a.order - b.order)
    .map(({ score: _score, strong: _strong, missing: _missing, order: _order, ...match }) => match)
}
