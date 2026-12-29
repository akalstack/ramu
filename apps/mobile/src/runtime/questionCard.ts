// Where a started thread's question can be answered in a conversation, for Next. No React Native in here, so it is unit
// tested.
import { threadKey } from '@ramu/shared/chat/reportPlaces'
import { reportPlacesOf } from './reportPlaces'
import type { TranscriptItem } from './types'

const flat = (items: readonly TranscriptItem[]): TranscriptItem[] =>
  items.flatMap((item) => (item.kind === 'summary' ? flat(item.items) : [item]))

/** The folds to open to reach a row inside `row`, outermost first; null when it is not in it. */
function foldsTo(row: TranscriptItem, id: string): string[] | null {
  if (row.id === id) return []
  if (row.kind !== 'summary' && row.kind !== 'events' && row.kind !== 'updates') return null
  // Threads started together are cards of one group, which has no fold.
  const fold = row.kind === 'summary' ? [`summary:${row.id}`] : row.kind === 'updates' ? [row.id] : []
  for (const item of row.items) {
    const inside = foldsTo(item, id)
    if (inside) return [...fold, ...inside]
  }
  return null
}

/**
 * The row whose card asks a thread's open question, the question's own id, and the folds that hide the card. Null when
 * no row does, or when it asks something else first.
 */
export function questionCard(
  items: readonly TranscriptItem[],
  rows: readonly TranscriptItem[],
  { taskId, requestId }: { taskId: string; requestId?: string },
): { question: string; row: string; index: number; folds: string[] } | null {
  const question = flat(items).findLast((item) => item.kind === 'thread-question' && item.taskId === taskId)
  if (question?.kind !== 'thread-question' || !question.open) return null
  if (requestId && question.requestId !== requestId) return null
  const key = threadKey({ taskId })
  const card =
    [...reportPlacesOf(items).rows].find(([, news]) => news.get(key)?.question === question.id)?.[0] ?? question.id
  for (const [index, row] of rows.entries()) {
    const folds = foldsTo(row, card)
    if (folds) return { question: question.id, row: row.id, index, folds }
  }
  return null
}
