import { foldEventRuns, foldUpdates, LOUD_GOALS, type EventFamily } from '@ramu/shared/chat/eventRuns'
import { dividerShown, withoutOpeningChanges, type DividerEvent } from '@ramu/shared/chat/threadDivider'
import { sameSender } from '@ramu/shared/chat/messageSender'
import { userMessageShown } from '@ramu/shared/chat/messageShown'
import { parseAnswerMessage } from '@ramu/shared/chat/questions'
import { space } from '../theme/scale'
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
export function drawsNothing(item: TranscriptItem, places: ReturnType<typeof reportPlacesOf>): boolean {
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

/**
 * How a row stands among the ones around it: a `line` is one small row of the shared step, a `card` a quiet bordered
 * one, a `block` a message, a picture or what waits for the person, and a `heading` the line over a turn's work.
 */
type RowShape = 'line' | 'card' | 'block' | 'heading'

const settled = (done: unknown): RowShape => (done ? 'card' : 'block')

/** Every kind of row chooses here, so a new one cannot be drawn without saying how much room it takes. */
const ROW_SHAPES: {
  [K in TranscriptItem['kind']]: RowShape | ((item: Extract<TranscriptItem, { kind: K }>) => RowShape)
} = {
  tool: 'line',
  tools: 'line',
  thinking: 'line',
  'earlier-work': 'line',
  updates: 'line',
  goal: 'line',
  memory: 'line',
  'project-started': 'line',
  'files-sent': 'block',
  'project-chosen': 'line',
  'project-context': 'line',
  'repository-rename': 'line',
  // What happened to the thread is a rule across the conversation, which keeps its room.
  note: (item) => (item.divider ? 'block' : 'line'),
  events: (item) => (item.family === 'divider' ? 'block' : item.family === 'started' ? 'card' : 'line'),
  permission: (item) => (item.outcome || item.decision ? 'line' : 'block'),
  // An answer the person sent is a small line, not one of their messages.
  user: (item) => (parseAnswerMessage(item.raw ?? item.text) ? 'line' : 'block'),
  summary: (item) => (item.earlier ? 'line' : 'heading'),
  threads: 'card',
  agents: 'card',
  report: 'card',
  plan: 'card',
  routine: 'card',
  question: (item) => settled(item.outcome || item.answers),
  'thread-question': (item) => settled(!item.open),
  elicitation: (item) => settled(item.outcome),
  secret: (item) => settled(item.outcome),
  text: 'block',
  error: 'block',
  interactive: 'block',
  image: 'block',
  theme: 'block',
  'inline-ui': 'block',
  'pull-request-writes': 'block',
  'work-split': 'block',
  'review-draft': 'block',
  recording: 'block',
  'settings-change': 'block',
  'tool-suggestion': 'block',
  continued: 'block',
  'checkout-clash': 'block',
  'turn-diff': 'block',
  changes: 'block',
  learning: 'block',
  end: 'block',
}

export function rowShape(item: TranscriptItem): RowShape {
  const shape = ROW_SHAPES[item.kind] as RowShape | ((item: TranscriptItem) => RowShape)
  return typeof shape === 'function' ? shape(item) : shape
}

/** The room between two rows of these shapes. Small rows bring their own and stand one step apart, as calls in a group. */
export function rowGap(above: RowShape, below: RowShape, close = false): number {
  const small = (shape: RowShape) => shape === 'line' || shape === 'card'
  if (above === 'line' && below === 'line') return 0
  if (small(above) && small(below)) return space.xs
  if (above === 'heading' && small(below)) return space.m
  return close ? space.s : space.l
}

/** The agent's words and work, which sit close together while its turn is at work and folded under its line. */
const step = (item: TranscriptItem) => item.kind === 'text' || rowShape(item) === 'line' || rowShape(item) === 'card'

/**
 * The room under each row but the last. A row that draws nothing leaves none, and the row above it stands as if the next
 * one were right there. `folded` rows are the steps of a finished turn, which all read as one block.
 */
export function rowGaps(
  rows: readonly TranscriptItem[],
  items: readonly TranscriptItem[],
  folded = false,
): ReadonlyMap<string, number> {
  const places = reportPlacesOf(items)
  const top = rows.findLastIndex((row) => row.kind === 'summary' && !!row.live)
  const live = rows[top]
  const from = live?.kind === 'summary' ? live.live?.from : undefined
  const steps = folded ? 0 : from === undefined ? -1 : rows.findIndex((row, at) => at > top && row.id === from)
  const gaps = new Map<string, number>()
  let above: { row: TranscriptItem; at: number } | undefined
  rows.forEach((row, at) => {
    if (drawsNothing(row, places)) {
      gaps.set(row.id, 0)
      return
    }
    if (above) {
      const working = steps >= 0 && above.at >= steps && step(above.row) && step(row)
      gaps.set(above.row.id, rowGap(rowShape(above.row), rowShape(row), working))
    }
    above = { row, at }
  })
  return gaps
}
