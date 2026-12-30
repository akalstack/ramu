import { occurrencesIn, readMarkdown, readNeedle } from '@ramu/shared/chat/readText'
import type { EarlierWork } from '@ramu/shared/chat/earlierWork'
import { questionKey } from '@ramu/shared/chat/questions'
import type { TranscriptItem } from './types'

type Row = TranscriptItem | { kind: string; id: string }
/** The line several calls fold to, as the transcript draws it. */
type GroupLine = (tools: Extract<TranscriptItem, { kind: 'tools' }>['tools']) => string
/** What rows of earlier work stand for: the steps read for the search, and the line such a row folds to. */
type Earlier = {
  steps: (marker: EarlierWork) => readonly TranscriptItem[] | undefined
  line: (marker: EarlierWork) => string
}
const NO_EARLIER: Earlier = { steps: () => undefined, line: () => '' }

/** A run of thought alone is drawn as one thought. */
export const thoughtsIn = (steps: readonly TranscriptItem[]): string =>
  steps.flatMap((step) => (step.kind === 'thinking' && step.text.trim() ? [step.text.trim()] : [])).join('\n\n')

/** Words a row shows, and the row inside it that draws them; `aside` words are beside its message, not in it. */
type Part = { item: string; text: string; folds: string[]; aside?: boolean }

/**
 * The words a row shows, folded steps included, each with the folds that hide them (outermost first). What a call was
 * given and printed is left out, as are Ramu's own messages to the agent.
 */
function rowParts(row: Row, groupLine: GroupLine, earlier: Earlier): Part[] {
  const item = row as TranscriptItem
  const shown = (text: string): Part[] => [{ item: item.id, text, folds: [] }]
  /** Words on a card, or beside a message: the row shows them, no message in it does. */
  const beside = (...words: (string | undefined)[]): Part[] =>
    words.flatMap((text) => (text ? [{ item: item.id, text, folds: [], aside: true }] : []))
  const inside = (fold: string, rows: readonly Row[]) =>
    rows
      .flatMap((child) => rowParts(child, groupLine, earlier))
      .map((part) => ({ ...part, folds: [fold, ...part.folds] }))
  switch (item.kind) {
    case 'user':
      if (item.from?.kind === 'ramu') return []
      return [...beside(...(item.attachments ?? []).map((file) => file.name)), ...shown(item.text)]
    case 'text':
      return shown(item.text)
    case 'thinking':
      return [{ item: item.id, text: item.text, folds: [`thinking:${item.id}`] }]
    case 'report': {
      const folds = [`report:${item.id}`]
      return [
        { item: item.id, text: item.name, folds: [], aside: true },
        { item: item.id, text: item.body, folds },
      ]
    }
    case 'error':
      return shown(item.message)
    case 'tool':
      return shown(`${item.verb} ${item.subject}`)
    case 'tools':
      return [
        ...(item.tools.length > 1 ? beside(groupLine(item.tools)) : []),
        ...inside(`tools:${item.tools[0]?.id ?? item.id}`, item.entries as Row[]),
      ]
    case 'earlier-work': {
      const fold = `work:${item.from}`
      const steps = earlier.steps(item) ?? []
      if (!item.steps) {
        const text = thoughtsIn(steps)
        return text ? [{ item: steps[0]!.id, text, folds: [fold] }] : []
      }
      return [...(item.steps > 1 ? beside(earlier.line(item)) : []), ...inside(fold, steps)]
    }
    case 'summary':
      return inside(`summary:${item.id}`, item.items)
    case 'events':
      // What happened to the thread is one line, with nothing to open for its words.
      if (item.family === 'divider')
        return item.items.flatMap((each) =>
          each.kind === 'note' ? [{ item: item.id, text: each.title, folds: [] }] : [],
        )
      return inside(`events:${item.id}`, item.items)
    case 'updates':
      return inside(item.id, item.items)
    case 'threads':
      return beside(item.request?.text, ...item.threads.map((thread) => thread.title))
    case 'agents':
      return beside(...item.agents.map((agent) => agent.name))
    case 'question':
    case 'thread-question': {
      const answers = item.kind === 'question' ? (item.answers ?? item.submitted) : undefined
      return beside(
        ...item.questions.flatMap((question) => [
          question.question,
          question.detail,
          ...question.options.flatMap((option) => [option.label, option.description]),
          answers?.[questionKey(question)],
        ]),
      )
    }
    case 'plan':
      return shown(item.entries.map((entry) => entry.content).join('\n'))
    case 'note':
      return shown(`${item.title} ${item.detail ?? ''}`)
    case 'goal':
      return shown(item.objective)
    case 'permission':
      return shown(`${item.title} ${item.command}`)
    default:
      return []
  }
}

/**
 * Messages as they read on screen, without Markdown's marks, and where the words last looked for stand in them. A reply
 * being written asks again all the time, so only what changed is read and searched. It holds the texts of the last
 * search only, and nothing without words to look for.
 */
let read = new Map<string, { text: string; needle: string; count: number }>()

export type FindMatch = {
  /** The top-level row, and its place among the rows. */
  id: string
  index: number
  folds: string[]
  /** The row that draws the words: `id`, or a step inside it. */
  item: string
  /** Which occurrence in that row's message this is, from 0; -1 for words beside the message. */
  nth: number
}

/**
 * Every occurrence of the query in the rows, in order, each naming its row and the folds to open to show it; case is
 * ignored.
 */
export function findInRows(
  rows: readonly Row[],
  query: string,
  groupLine: GroupLine = () => '',
  earlier: Earlier = NO_EARLIER,
): FindMatch[] {
  const needle = readNeedle(query)
  const before = read
  read = new Map()
  if (!needle) return []
  const countIn = (source: string): number => {
    let known = read.get(source) ?? before.get(source)
    if (known?.needle !== needle) {
      const text = known?.text ?? readMarkdown(source).text
      known = { text, needle, count: occurrencesIn(text, needle).length }
    }
    read.set(source, known)
    return known.count
  }
  const matches: FindMatch[] = []
  rows.forEach((row, index) => {
    const counted = new Map<string, number>()
    for (const part of rowParts(row, groupLine, earlier)) {
      for (let found = countIn(part.text); found > 0; found--) {
        const nth = part.aside ? -1 : (counted.get(part.item) ?? 0)
        if (!part.aside) counted.set(part.item, nth + 1)
        matches.push({ id: row.id, index, folds: part.folds, item: part.item, nth })
      }
    }
  })
  return matches
}

/** The match a new search starts at: the last one at or above the last row on screen, else the first below it. */
export const nearestMatch = (matches: readonly FindMatch[], lastSeen: number): number =>
  Math.max(
    0,
    matches.findLastIndex((match) => match.index <= lastSeen),
  )

/** A name for each match that stays its own as rows arrive above or below it. */
export function matchKeys(matches: readonly FindMatch[]): string[] {
  const alike = new Map<string, number>()
  return matches.map(({ id, item, nth }) => {
    const name = `${id}|${item}|${nth}`
    const count = alike.get(name) ?? 0
    alike.set(name, count + 1)
    return `${name}|${count}`
  })
}
