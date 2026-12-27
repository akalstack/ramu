import type { TranscriptItem } from './types'

type Row = TranscriptItem | { kind: string; id: string }

/** Words a row shows, and the row inside it that draws them; `aside` words are beside its message, not in it. */
type Part = { item: string; text: string; folds: string[]; aside?: boolean }

/** The words a row shows, folded steps included, each with the folds that hide them (outermost first). */
function rowParts(row: Row): Part[] {
  const item = row as TranscriptItem
  const shown = (text: string): Part[] => [{ item: item.id, text, folds: [] }]
  const inside = (fold: string, rows: readonly Row[]) =>
    rows.flatMap(rowParts).map((part) => ({ ...part, folds: [fold, ...part.folds] }))
  switch (item.kind) {
    case 'user':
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
      return inside(`tools:${item.tools[0]?.id ?? item.id}`, item.entries as Row[])
    case 'summary':
      return inside(`summary:${item.id}`, item.items)
    case 'events':
      if (item.family === 'divider')
        return item.items.flatMap((each) =>
          each.kind === 'note'
            ? [
                { item: item.id, text: each.title, folds: [] },
                { item: item.id, text: each.detail ?? '', folds: [`events:${item.id}`] },
              ]
            : [],
        )
      return inside(`events:${item.id}`, item.items)
    case 'updates':
      return inside(item.id, item.items)
    case 'plan':
      return shown(item.entries.map((entry) => entry.content).join('\n'))
    case 'note':
      // Why a change happened is behind its divider.
      if (item.divider)
        return [
          { item: item.id, text: item.title, folds: [] },
          { item: item.id, text: item.detail ?? '', folds: [`note:${item.id}`] },
        ]
      return shown(`${item.title} ${item.detail ?? ''}`)
    case 'goal':
      return shown(item.objective)
    case 'permission':
      return shown(`${item.title} ${item.command}`)
    default:
      return []
  }
}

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
export function findInRows(rows: readonly Row[], query: string): FindMatch[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const matches: FindMatch[] = []
  rows.forEach((row, index) => {
    const counted = new Map<string, number>()
    for (const part of rowParts(row)) {
      const text = part.text.toLowerCase()
      for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
        const nth = part.aside ? -1 : (counted.get(part.item) ?? 0)
        if (!part.aside) counted.set(part.item, nth + 1)
        matches.push({ id: row.id, index, folds: part.folds, item: part.item, nth })
      }
    }
  })
  return matches
}
