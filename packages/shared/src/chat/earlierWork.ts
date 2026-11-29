// The work of a long thread's earlier turns (its calls, their output and its thoughts) is nearly all of the thread, and
// sits folded under replies that say what came of it. A client that asks is given each run of it as one marker, which
// reads the run when it is opened. What people said and were told is always there.
import type { AgentEvent } from '../types'
import { isAbilityToolCall, ramuToolHasOwnUi } from './ramuTools'

/** The newest rows, which stay whole: what is on screen, and what the thread's current state is read from. */
export const WHOLE_ROWS = 600

export interface Row {
  seq: number
  event: AgentEvent
}

export type EarlierWork = Extract<AgentEvent, { kind: 'earlier-work' }>

/**
 * Bookkeeping neither app draws, such as the context size after each call. It stays, and never splits a run: the steps
 * on both sides of it read as one.
 */
const UNSEEN: ReadonlySet<AgentEvent['kind']> = new Set([
  'context',
  'usage',
  'title',
  'queue',
  'request-resolved',
  'question-state',
])

/** Artifact rows are read from their calls' own input and results, by name even when the catalog made the call. */
const READ_BY_NAME = /artifact_|tool_invoke/

/**
 * `rows` with each run of finished work up to `edge` as one marker. A call goes only together with its result, and
 * stays when it failed or is still running (failures are never out of sight), when another row stands on it (`keep`, the calls that started helpers), or
 * when a helper made it, since that helper's own screen reads it.
 */
export function leaveOutWork<T extends Row>(rows: T[], edge: number, keep: ReadonlySet<string>): (T | Row)[] {
  const calls = new Map<string, { used?: boolean; done?: boolean; kept?: boolean }>()
  for (const { seq, event } of rows) {
    if (seq > edge || event.agentId || (event.kind !== 'tool-use' && event.kind !== 'tool-result')) continue
    const call = calls.get(event.toolUseId) ?? {}
    calls.set(event.toolUseId, call)
    if (event.kind === 'tool-use') {
      call.used = true
      if (READ_BY_NAME.test(event.name) || event.status === 'failed') call.kept = true
    } else {
      call.done = !event.running
      if (event.isError || event.status === 'failed') call.kept = true
    }
  }
  const leaves = ({ seq, event }: Row) => {
    if (seq > edge || event.agentId) return false
    if (event.kind === 'thinking') return true
    if (event.kind !== 'tool-use' && event.kind !== 'tool-result') return false
    const call = calls.get(event.toolUseId)
    return !!call?.used && !!call.done && !call.kept && !keep.has(event.toolUseId)
  }
  const shown: (T | Row)[] = []
  for (let start = 0; start < rows.length; start++) {
    if (!leaves(rows[start]!)) {
      shown.push(rows[start]!)
      continue
    }
    let end = start
    for (let next = start + 1; next < rows.length; next++)
      if (leaves(rows[next]!)) end = next
      else if (!UNSEEN.has(rows[next]!.event.kind)) break
    const between = rows.slice(start, end + 1)
    const run = between.filter(leaves)
    const steps = run.filter(
      ({ event }) => event.kind === 'tool-use' && !isAbilityToolCall(event) && !ramuToolHasOwnUi(event),
    ).length
    // A run of output alone, or of calls shown elsewhere, has no row of its own to stand for.
    if (steps || run.some(({ event }) => event.kind === 'thinking' && event.text.trim())) {
      const at = run.find(({ event }) => event.at !== undefined)?.event.at
      const endedAt = run.findLast(({ event }) => event.at !== undefined)?.event.at
      shown.push({
        // Between two rows, so neither row can take its place when one is read or changes.
        seq: run[0]!.seq - 0.5,
        event: {
          kind: 'earlier-work',
          from: run[0]!.seq,
          to: run.at(-1)!.seq,
          steps,
          ...(at === undefined ? {} : { at }),
          ...(endedAt === undefined ? {} : { endedAt }),
        },
      })
    }
    shown.push(...between.filter((row) => !leaves(row)))
    start = end
  }
  return shown
}

/** The most rows one read of earlier work asks for. */
export const MAX_WORK_ROWS = 2_000

/** The reads that bring back every run left out of `events`, for a search that must see them all. */
export function workSpans(events: Iterable<AgentEvent>): { from: number; to: number }[] {
  const spans: { from: number; to: number }[] = []
  for (const event of events) {
    if (event.kind !== 'earlier-work') continue
    const last = spans.at(-1)
    if (last && event.to - last.from < MAX_WORK_ROWS) last.to = event.to
    else spans.push({ from: event.from, to: event.to })
  }
  return spans
}

/**
 * Puts rows `from` to `to`, as read, where their markers stood. A row already held stays, since it may have changed
 * since that read.
 */
export function openWork<T>(
  held: Map<number, T>,
  { from, to }: { from: number; to: number },
  read: readonly Row[],
  eventOf: (item: T) => AgentEvent,
  itemOf: (row: Row) => T,
): void {
  for (const [seq, item] of [...held]) {
    const event = eventOf(item)
    if (event.kind === 'earlier-work' && event.from >= from && event.to <= to) held.delete(seq)
  }
  for (const row of read) if (!held.has(row.seq)) held.set(row.seq, itemOf(row))
}
