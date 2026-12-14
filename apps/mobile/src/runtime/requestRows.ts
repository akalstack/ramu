import type { AgentEvent, ThreadInputSummary } from '@ramu/shared/types'
import { inputSummary } from '@ramu/shared/chat/inputSummary'
import { readTranscriptChanges, type TranscriptChanges } from '@ramu/shared/transcriptChanges'
import { mergeTranscript } from './transcriptChanges'

type Rows = Map<number, AgentEvent>
type Row = { seq: number; event: AgentEvent }

const ASKING: ReadonlySet<AgentEvent['kind']> = new Set([
  'question',
  'permission-request',
  'elicitation',
  'secret-request',
])

/** Whether these rows hold every request the thread's summary names. */
function named(events: AgentEvent[], waiting: ThreadInputSummary | null | undefined): boolean {
  const asked = new Set(events.flatMap((e) => (ASKING.has(e.kind) && 'requestId' in e ? [e.requestId] : [])))
  return (waiting?.requests ?? []).every((request) => asked.has(request.requestId))
}

/**
 * Reads one thread's transcript until the requests waiting on the person are in it, without reading the rest of the
 * host. `apply` puts what was read into the rows held by then, keeping what arrived live meanwhile; `found` is false
 * when the thread has no such request.
 */
export async function readRequestRows({
  held,
  cursor,
  waiting,
  onScreen,
  tail,
  changes,
}: {
  held: ReadonlyMap<number, AgentEvent> | undefined
  /** Where the last full read of `held` stopped. */
  cursor: number | undefined
  waiting: ThreadInputSummary | null | undefined
  /** An open thread keeps its whole history, so its rows are never swapped for the last turns. */
  onScreen: boolean
  tail: () => Promise<{ complete: boolean; events: Row[] }>
  changes: (cursor: number, knownLastSeq: number, snapshotAfter: number) => Promise<TranscriptChanges>
}): Promise<{
  apply: (current: ReadonlyMap<number, AgentEvent> | undefined) => Rows
  cursor?: number
  found: boolean
}> {
  const lastSeq = Math.max(0, ...(held?.keys() ?? []))
  const read = (from: number) => readTranscriptChanges((at, after) => changes(at, lastSeq, after), from)
  /** A read in place of the held rows still keeps the ones written after it. */
  const newer = (rows: Rows, current: ReadonlyMap<number, AgentEvent> | undefined, after: number) => {
    for (const [seq, event] of current ?? []) if (seq > after) rows.set(seq, event)
    return rows
  }
  const full = (result: TranscriptChanges) => ({
    apply: (current: ReadonlyMap<number, AgentEvent> | undefined) => {
      const rows = mergeTranscript(current, result)
      return result.reset ? newer(rows, current, result.lastSeq) : rows
    },
    cursor: result.cursor,
  })
  const settle = (next: Omit<Awaited<ReturnType<typeof readRequestRows>>, 'found'>) => ({
    ...next,
    found: named([...next.apply(held).values()], waiting),
  })

  if (held && cursor) {
    const caughtUp = settle(full(await read(cursor)))
    if (caughtUp.found) return caughtUp
  } else if (!onScreen) {
    // The last turns usually hold what waits, in one small answer.
    const last = await tail()
    const events = last.events.map((row) => row.event)
    if (last.complete || (named(events, waiting) && (inputSummary(events, '')?.count ?? 0) >= (waiting?.count ?? 0))) {
      const end = last.events.at(-1)?.seq ?? 0
      return settle({
        apply: (current) => newer(new Map(last.events.map((row) => [row.seq, row.event])), current, end),
      })
    }
  }
  return settle(full(await read(0)))
}
