import type { AgentEvent } from './types'

/** What `agent.changes` answers: the rows that changed since a cursor, or a full snapshot when `reset`. */
export interface TranscriptChanges {
  reset: boolean
  cursor: number
  lastSeq: number
  revision: number
  events: { seq: number; event: AgentEvent }[]
  /** A long catch-up came in parts and this is not the last: ask again from `cursor`. */
  more?: boolean
  /** A snapshot coming in parts: the next part starts after this seq. */
  after?: number
}

/** Asks `agent.changes` from a cursor, in parts and with tools' pictures left out, for the snapshot part after a seq. */
type ReadChanges = (cursor: number, snapshotAfter: number) => Promise<TranscriptChanges>

/** Far more parts than any thread needs; a host that kept saying `more` would otherwise never let the read end. */
const MAX_PARTS = 500

/**
 * Reads everything that changed since `cursor`, asking for a long catch-up in parts so no single answer carries a
 * whole transcript. A part that turns into a snapshot (the cursor stopped being usable midway) replaces what was
 * gathered.
 */
export async function readTranscriptChanges(read: ReadChanges, cursor: number): Promise<TranscriptChanges> {
  let result = await read(cursor, 0)
  let parts = 1
  const events = [...result.events]
  for (; result.more && !result.reset && parts < MAX_PARTS; parts++) {
    result = await read(result.cursor, 0)
    if (result.reset) events.length = 0
    events.push(...result.events)
  }
  if (!result.reset)
    return { reset: false, cursor: result.cursor, lastSeq: result.lastSeq, revision: result.revision, events }
  // A snapshot in parts: keep the first part's cursor, so rows edited while it was read still arrive next time.
  const { cursor: from, lastSeq, revision } = result
  for (; result.more && result.after !== undefined && parts < MAX_PARTS; parts++) {
    result = await read(from, result.after)
    events.push(...result.events)
  }
  return { reset: true, cursor: from, lastSeq, revision, events }
}
