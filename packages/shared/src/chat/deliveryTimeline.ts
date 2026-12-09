import type { DeliveryEntry, DeliveryRequester } from '../ship'
import type { AgentEvent } from '../types/agent'

export type DeliveryEvent = Extract<AgentEvent, { kind: 'delivery' }>

/**
 * Each delivery's steps as one card at the place it started: the first event of a delivery stands for all of its
 * entries, in order, and its later events draw nothing. The card so updates in place while the delivery runs.
 */
export function foldDeliveries(events: readonly AgentEvent[]): Map<AgentEvent, DeliveryEvent | null> {
  const folded = new Map<AgentEvent, DeliveryEvent | null>()
  const cards = new Map<string, DeliveryEvent>()
  for (const event of events) {
    if (event.kind !== 'delivery') continue
    const card = cards.get(event.deliveryId)
    if (card) {
      card.entries.push(...event.entries)
      folded.set(event, null)
      continue
    }
    const first: DeliveryEvent = { ...event, entries: [...event.entries] }
    cards.set(event.deliveryId, first)
    folded.set(event, first)
  }
  return folded
}

/** Steps after which nothing more happens in this delivery. */
const ENDS = new Set<DeliveryEntry['step']>(['returned', 'blocked', 'done'])

/** How a delivery stands: still under way, landed, went back to the thread, or could not land. */
export type DeliveryOutcome = 'running' | 'landed' | 'returned' | 'blocked'

export function deliveryOutcome(entries: readonly DeliveryEntry[]): DeliveryOutcome {
  const last = entries.at(-1)
  if (entries.some((entry) => entry.step === 'landed')) return 'landed'
  if (last?.step === 'returned') return 'returned'
  if (last?.step === 'blocked') return 'blocked'
  return 'running'
}

/** One line of the card: an English catalog key with `{0}`-style places, how it went, and what it adds below. */
export interface DeliveryLine {
  label: string
  values?: Record<string, string | number>
  /** `live` is the step under way now; a finished step is `done`, or `failed` when it went wrong. */
  state: 'done' | 'live' | 'failed'
  /** Files or a check's log, shown under the line. */
  detail?: string
}

const REQUESTED: Record<DeliveryRequester, string> = {
  person: 'You asked to deliver',
  thread: 'The thread asked to deliver',
  'ramu-chat': 'Ramu’s chat asked to deliver',
  other: 'Another thread asked to deliver',
  parent: 'The thread that started it asked to deliver',
  auto: 'Goal verified, so Ramu is delivering',
}

const STEP: Record<'regenerating' | 'ci' | 'bisecting' | 'landing', string> = {
  regenerating: 'Rebuilding generated files',
  ci: 'Waiting for CI',
  bisecting: 'Finding the branch that fails',
  landing: 'Landing on main',
}

const FILES_SHOWN = 8
const files = (list: readonly string[] | undefined) =>
  list?.length
    ? list.slice(0, FILES_SHOWN).join('\n') + (list.length > FILES_SHOWN ? `\n+${list.length - FILES_SHOWN}` : '')
    : undefined

/**
 * The card's lines, oldest first. A check that started and ended reads as one line, its result; the newest entry of a
 * delivery still under way is live.
 */
export function deliveryLines(entries: readonly DeliveryEntry[]): DeliveryLine[] {
  const lines: DeliveryLine[] = []
  const running = deliveryOutcome(entries) === 'running' && !ENDS.has(entries.at(-1)?.step ?? 'done')
  entries.forEach((entry, index) => {
    const next = entries[index + 1]
    // A check's start is folded into the line that says how it ended.
    if (entry.step === 'checking' && next?.step === 'check' && (!entry.command || entry.command === next.command))
      return
    const line = lineOf(entry)
    if (!line) return
    lines.push({ ...line, state: line.state ?? (running && index === entries.length - 1 ? 'live' : 'done') })
  })
  return lines
}

function lineOf(entry: DeliveryEntry): (Omit<DeliveryLine, 'state'> & { state?: DeliveryLine['state'] }) | null {
  switch (entry.step) {
    case 'requested':
      return { label: REQUESTED[entry.by] }
    case 'queued':
      return entry.position > 1
        ? { label: entry.again ? 'Back in line · {0} ahead' : 'In line · {0} ahead', values: { 0: entry.position - 1 } }
        : { label: entry.again ? 'Back in line · next' : 'In line · next' }
    case 'merging':
      return entry.with?.length
        ? {
            label: 'Merging main, with {0} other threads',
            values: { 0: entry.with.length },
            detail: entry.with.join('\n'),
          }
        : { label: 'Merging main' }
    case 'regenerating':
    case 'ci':
    case 'bisecting':
    case 'landing':
      return { label: STEP[entry.step] }
    case 'checking':
      return entry.command ? { label: 'Running {0}', values: { 0: entry.command } } : { label: 'Running checks' }
    case 'check':
      return entry.ok
        ? { label: '{0} passed', values: { 0: entry.command || 'Checks' } }
        : {
            label: '{0} failed',
            values: { 0: entry.command || 'Checks' },
            state: 'failed',
            ...(entry.output ? { detail: entry.output } : {}),
          }
    case 'landed':
      return {
        label: entry.pushed ? 'Landed on {0} as {1}, pushed' : 'Landed on {0} as {1}',
        values: { 0: entry.branch, 1: entry.commit.slice(0, 7) },
        ...(entry.settled?.length ? { detail: files(entry.settled) } : {}),
      }
    case 'returned':
      return entry.reason === 'conflict'
        ? { label: 'Conflicts with main, handed back to the thread', state: 'failed', detail: files(entry.files) }
        : {
            label: '{0} failed, handed back to the thread',
            values: { 0: entry.command || 'Checks' },
            state: 'failed',
          }
    case 'blocked':
      return { label: 'Could not land', state: 'failed', detail: entry.reason }
    case 'done':
      return { label: 'Moved to Done' }
  }
}

/** The card's title, by how the delivery stands. */
export const DELIVERY_TITLES: Record<DeliveryOutcome, string> = {
  running: 'Delivering',
  landed: 'Delivered',
  returned: 'Delivery handed back',
  blocked: 'Delivery stopped',
}
