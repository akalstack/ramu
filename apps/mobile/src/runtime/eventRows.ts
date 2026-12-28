import { foldEventRuns, foldUpdates, LOUD_GOALS, type EventFamily } from '@ramu/shared/chat/eventRuns'
import { dividerShown, withoutOpeningChanges, type DividerEvent } from '@ramu/shared/chat/threadDivider'
import { sameSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import { reportPlacesOf } from './reportPlaces'
import type { TranscriptItem } from './types'

/** Whether a received message has anything for the person to see; `raw` is what was sent, its hidden context included. */
export const itemMessageShown = (item: Extract<TranscriptItem, { kind: 'user' }>) =>
  userMessageShown({ text: item.raw ?? item.text, from: item.from, attachments: item.attachments })

/** What happened to the thread, when the row is that and nothing else. */
export function dividersOf(item: TranscriptItem): DividerEvent[] | null {
  if (item.kind === 'note') return item.divider ? [item.divider] : null
  return item.kind === 'events' && item.family === 'divider'
    ? item.items.flatMap((each) => dividersOf(each) ?? [])
    : null
}

/** Another place in the conversation or the screen already says it, so the row is empty. */
function drawsNothing(item: TranscriptItem, places: ReturnType<typeof reportPlacesOf>): boolean {
  if (places.asked.has(item.id)) return true
  const events = dividersOf(item)
  if (events) return !dividerShown(events)
  if (item.kind === 'note') return !!item.wait && !!item.limit
  if (item.kind !== 'user') return item.kind === 'end'
  if (!itemMessageShown(item)) return true
  return item.from?.kind === 'thread-report' && places.left.get(item.id)?.length === 0
}

function familyOf(item: TranscriptItem): EventFamily | null {
  if (item.kind === 'threads') return item.request ? null : 'started'
  if (item.kind !== 'note') return null
  if (item.divider) return 'divider'
  return item.thread ? 'threads' : item.goalNote ? 'goal' : null
}

/** Whether a row is a small line about something that happened, which may fold among others. */
const quietRow = (item: TranscriptItem): boolean =>
  item.kind === 'events'
    ? item.items.every(quietRow)
    : item.kind === 'note' && (!!item.thread || !!item.quiet || (!!item.goalNote && !LOUD_GOALS.has(item.goalNote)))

/** A run keeps its object while its items do, so the list does not draw it again for news elsewhere. */
const runs = new WeakMap<TranscriptItem, Extract<TranscriptItem, { kind: 'events' }>>()
const updates = new WeakMap<TranscriptItem, Extract<TranscriptItem, { kind: 'updates' }>>()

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
  const told = withoutOpeningChanges(
    rows.filter((item) => item.kind !== 'note' || !places.asked.has(item.id)),
    (item) => (item.kind === 'end' ? [] : dividersOf(item)),
  )
  const hidden = (item: TranscriptItem) => drawsNothing(item, places)
  // A divider that comes to nothing still joins the ones beside it, which it may cancel out.
  const apart = (item: TranscriptItem) => !dividersOf(item) && hidden(item)
  const folded = foldEventRuns(told, familyOf, apart).map((row): TranscriptItem => {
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
  return foldUpdates(folded, quietRow, hidden).map((row) => {
    if (!('items' in row) || row.kind !== 'updates' || 'id' in row) return row as TranscriptItem
    const [first] = row.items
    const known = updates.get(first)
    if (known && known.items.length === row.items.length && known.items.every((item, at) => item === row.items[at]))
      return known
    const next = { kind: 'updates' as const, id: `updates:${first.id}`, items: row.items as TranscriptItem[] }
    updates.set(first, next)
    return next
  })
}

/** Rows one line tall that bring their own room, being tall enough for a finger. */
const compact = (item: TranscriptItem) =>
  (item.kind === 'note' && !item.divider) ||
  (item.kind === 'events' && item.family !== 'divider') ||
  item.kind === 'updates' ||
  item.kind === 'threads' ||
  item.kind === 'goal'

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

/** The messages right under another from the same sender, whose header names both. */
export function followingRows(rows: readonly TranscriptItem[], items: readonly TranscriptItem[]): ReadonlySet<string> {
  const places = reportPlacesOf(items)
  const following = new Set<string>()
  let last: TranscriptItem | undefined
  for (const row of rows) {
    if (drawsNothing(row, places)) continue
    if (row.kind === 'user' && last?.kind === 'user' && sameSender(last.from, row.from)) following.add(row.id)
    last = row
  }
  return following
}

/** The agent's words and work, which sit close together while its turn is at work. */
const step = (item: TranscriptItem) =>
  ['text', 'thinking', 'tool', 'tools', 'agents', 'earlier-work'].includes(item.kind) ||
  (item.kind === 'summary' && !!item.earlier)

/**
 * The rows with a small gap under them: a step of the turn at work with another right after it, so they read as one
 * block, and the line that folds the older steps, which stands closer to what follows than to the message above.
 */
export function stepRows(rows: readonly TranscriptItem[]): string[] {
  const top = rows.findLastIndex((row) => row.kind === 'summary' && !!row.live)
  const live = rows[top]
  const from = live?.kind === 'summary' ? live.live?.from : undefined
  const at = from === undefined ? -1 : rows.findIndex((row, index) => index > top && row.id === from)
  if (at < 0) return []
  return rows.flatMap((row, index) => {
    const next = rows[index + 1]
    return index >= at && next && step(row) && (step(next) || row.kind === 'summary') ? [row.id] : []
  })
}
