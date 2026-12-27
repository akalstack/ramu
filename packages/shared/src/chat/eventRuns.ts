// Small event rows of one family with nothing drawn between them, read as one row. Worked out when drawing, so
// conversations saved before read the same way, and a run keeps its first item's place while more arrive.

import type { AgentEvent } from '../types'
import type { GoalChangeType } from './goalHistory'
import { threadNoteOf } from './threadNotes'

export type EventFamily = 'threads' | 'started' | 'goal'

/** Small lines of different kinds with nothing between them, read as one: "4 updates". */
export interface UpdateRun<T> {
  kind: 'updates'
  items: [T, ...T[]]
}

/** Goal changes the person has to see. */
export const LOUD_GOALS = new Set<GoalChangeType>(['blocked', 'stalled', 'turn-limit', 'paused'])
const QUIET = new Set<AgentEvent['kind']>(['host-slept', 'queue-resumed', 'queue-sent'])

/**
 * Whether an event is a line that may fold among others: something that happened, with nothing for the person to do.
 * One that failed, needs them or offers its own way back stays in view; a note about a thread is let in, since the
 * folded line says that it holds an Undo.
 */
export function quietLine(event: AgentEvent, goal?: GoalChangeType): boolean {
  if (event.kind === 'compaction') return event.state === 'completed'
  if (event.kind === 'recovery') return !event.setupOmissions
  if (event.kind === 'goal') return !!goal && !LOUD_GOALS.has(goal)
  return QUIET.has(event.kind) || !!threadNoteOf(event)
}

/** Fewer lines than this are quicker to read than to open. */
const UPDATES = 3

/**
 * The rows with each stretch of small lines as one. The caller leaves out of `isLine` whatever needs the person, failed
 * or can only be undone there, unless the folded line says so.
 */
export function foldUpdates<T>(
  rows: readonly T[],
  isLine: (row: T) => boolean,
  hidden: (row: T) => boolean = () => false,
): (T | UpdateRun<T>)[] {
  const out: (T | UpdateRun<T>)[] = []
  let stretch: T[] = []
  const close = () => {
    const lines = stretch.filter((row) => !hidden(row))
    if (lines.length < UPDATES) out.push(...stretch)
    else out.push({ kind: 'updates', items: lines as [T, ...T[]] }, ...stretch.filter(hidden))
    stretch = []
  }
  for (const row of rows) {
    if (isLine(row) || (stretch.length && hidden(row))) stretch.push(row)
    else {
      close()
      out.push(row)
    }
  }
  close()
  return out
}

/** One or more items of a family back to back. `items[0]` names the row, so its count changes in place. */
export interface EventRun<T> {
  kind: 'event-run'
  family: EventFamily
  items: [T, ...T[]]
}

/**
 * The items with each run of one family as one, a run of a single item included. What draws nothing (`hidden`) neither
 * ends a run nor belongs to it: it follows the run it stood in.
 */
export function foldEventRuns<T>(
  items: readonly T[],
  familyOf: (item: T) => EventFamily | null,
  hidden: (item: T) => boolean = () => false,
): (T | EventRun<T>)[] {
  const out: (T | EventRun<T>)[] = []
  // The run still open, and what drew nothing since its last item.
  let run: EventRun<T> | undefined
  let passed: T[] = []
  for (const item of items) {
    if (hidden(item)) {
      if (run) passed.push(item)
      else out.push(item)
      continue
    }
    const family = familyOf(item)
    if (family && run?.family === family) {
      run.items.push(item)
      continue
    }
    out.push(...passed)
    passed = []
    run = family ? { kind: 'event-run', family, items: [item] } : undefined
    out.push(run ?? item)
  }
  return [...out, ...passed]
}
