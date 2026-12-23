import type { TranscriptItem } from './types'

type Row = TranscriptItem | { kind: string; id: string }

/** The words a row shows, folded steps included, each with the folds that hide them (outermost first). */
function rowParts(row: Row): { text: string; folds: string[] }[] {
  const item = row as TranscriptItem
  const shown = (text: string) => [{ text, folds: [] }]
  const inside = (fold: string, rows: readonly Row[]) =>
    rows.flatMap(rowParts).map((part) => ({ text: part.text, folds: [fold, ...part.folds] }))
  switch (item.kind) {
    case 'user':
    case 'text':
      return shown(item.text)
    case 'thinking':
      return [{ text: item.text, folds: [`thinking:${item.id}`] }]
    case 'report':
      return shown(`${item.name} ${item.body}`)
    case 'error':
      return shown(item.message)
    case 'tool':
      return shown(`${item.verb} ${item.subject}`)
    case 'tools':
      return inside(`tools:${item.tools[0]?.id ?? item.id}`, item.entries as Row[])
    case 'summary':
      return inside(`summary:${item.id}`, item.items)
    case 'events':
      return inside(`events:${item.id}`, item.items)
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
 * Every occurrence of the query in the rows, in order, each naming its row and the folds to open to show it; case is
 * ignored.
 */
export function findInRows(rows: readonly Row[], query: string): { id: string; index: number; folds: string[] }[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return []
  const matches: { id: string; index: number; folds: string[] }[] = []
  rows.forEach((row, index) => {
    for (const part of rowParts(row)) {
      const text = part.text.toLowerCase()
      for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length))
        matches.push({ id: row.id, index, folds: part.folds })
    }
  })
  return matches
}
