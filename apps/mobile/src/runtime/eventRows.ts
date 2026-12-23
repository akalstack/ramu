import { foldEventRuns, type EventFamily } from '@ramu/shared/chat/eventRuns'
import { ramuMessageShown } from '@ramu/shared/chat/ramuMessages'
import { reportPlacesOf } from './reportPlaces'
import type { TranscriptItem } from './types'

/** Another place in the conversation or the screen already says it, so the row is empty. */
function drawsNothing(item: TranscriptItem, places: ReturnType<typeof reportPlacesOf>): boolean {
  if (places.asked.has(item.id)) return true
  if (item.kind === 'note') return !!item.wait && !!item.limit
  if (item.kind !== 'user') return item.kind === 'end'
  if (item.from?.kind === 'ramu') return !ramuMessageShown(item.from)
  return item.from?.kind === 'thread-report' && places.left.get(item.id)?.length === 0
}

function familyOf(item: TranscriptItem): EventFamily | null {
  if (item.kind === 'threads') return item.request ? null : 'started'
  if (item.kind !== 'note') return null
  return item.thread ? 'threads' : item.goalNote ? 'goal' : null
}

/** A run keeps its object while its items do, so the list does not draw it again for news elsewhere. */
const runs = new WeakMap<TranscriptItem, Extract<TranscriptItem, { kind: 'events' }>>()

/**
 * The rows with small event rows of one family back to back as one, as on the desktop. A run is named by its first item,
 * so its row stays the same one while more arrive.
 */
export function withEventRuns(
  rows: readonly TranscriptItem[],
  /** Every item of the thread, which says what a started thread's own row already shows. */
  items: readonly TranscriptItem[],
): TranscriptItem[] {
  const places = reportPlacesOf(items)
  // A start its thread's own row already shows is left out whole; other empty rows keep their place for what points there.
  const told = rows.filter((item) => item.kind !== 'note' || !places.asked.has(item.id))
  return foldEventRuns(told, familyOf, (item) => drawsNothing(item, places)).map((row) => {
    if (row.kind !== 'event-run') return row
    const [first] = row.items
    if (row.items.length === 1) return first
    const known = runs.get(first)
    if (known && known.items.length === row.items.length && known.items.every((item, at) => item === row.items[at]))
      return known
    const run = { kind: 'events' as const, id: first.id, family: row.family, items: row.items }
    runs.set(first, run)
    return run
  })
}

/** Rows one line tall that bring their own room, being tall enough for a finger. */
const compact = (item: TranscriptItem) =>
  item.kind === 'note' || item.kind === 'events' || item.kind === 'threads' || item.kind === 'goal'

/**
 * The rows with no gap under them: an event row with another right after it, and whatever draws nothing, which would
 * otherwise leave the gap of a whole message behind.
 */
export function closeRows(rows: readonly TranscriptItem[], items: readonly TranscriptItem[]): ReadonlySet<string> {
  const places = reportPlacesOf(items)
  const close = new Set<string>()
  let last: TranscriptItem | undefined
  for (const row of rows) {
    if (drawsNothing(row, places)) {
      close.add(row.id)
      continue
    }
    if (last && compact(last) && compact(row)) close.add(last.id)
    last = row
  }
  return close
}
