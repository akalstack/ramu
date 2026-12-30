import type { TranscriptPosition } from '@ramu/shared/transcriptPage'
import type { AgentEvent } from '@ramu/shared/types'

/** A transcript as the host numbers it, with the host's change counter for those rows. */
export interface HeldTranscript {
  rows: ReadonlyMap<number, { event: AgentEvent }>
  cursor: number
  /** Where a copy that begins with a page stands; none for one read whole. */
  position?: TranscriptPosition
}

/** Enough for moving between recent threads; an older one reads its transcript again. */
const MAX_HELD = 24
/** All of them together, in characters: a few very long threads are as heavy as hundreds of short ones. */
export const MAX_HELD_CHARS = 48 * 1024 * 1024

interface Held {
  transcript: HeldTranscript
  /** Its size when last weighed, at this many rows. */
  chars: number
  weighedAt: number
}
const held = new Map<string, Held>()
const keyOf = (host: string, sessionId: string) => JSON.stringify([host, sessionId])

function charsOf(value: unknown): number {
  if (typeof value === 'string') return value.length
  if (typeof value !== 'object' || value === null) return 8
  let chars = 16
  for (const part of Object.values(value)) chars += charsOf(part)
  return chars
}

/** Outlives the chat's view, so reopening a thread reads only what changed instead of its whole transcript. */
export function heldTranscript(host: string, sessionId: string): HeldTranscript | undefined {
  return held.get(keyOf(host, sessionId))?.transcript
}

export function holdTranscript(host: string, sessionId: string, transcript: HeldTranscript) {
  const key = keyOf(host, sessionId)
  const before = held.get(key)
  // A reply being written comes here many times a second, so a thread is weighed again only once it has grown a tenth.
  const entry =
    before && transcript.rows.size >= before.weighedAt && transcript.rows.size <= before.weighedAt * 1.1
      ? { ...before, transcript }
      : { transcript, chars: weigh(transcript), weighedAt: transcript.rows.size }
  // Re-inserting keeps the map in order of use, so the oldest entry is the one to drop.
  held.delete(key)
  held.set(key, entry)
  let chars = 0
  for (const each of held.values()) chars += each.chars
  for (const [oldest, each] of held) {
    // The thread just read stays, whatever its size.
    if (oldest === key || (held.size <= MAX_HELD && chars <= MAX_HELD_CHARS)) break
    held.delete(oldest)
    chars -= each.chars
  }
}

function weigh({ rows }: HeldTranscript) {
  let chars = 0
  for (const { event } of rows.values()) chars += charsOf(event)
  return chars
}

export const lastSeqOf = (rows: ReadonlyMap<number, unknown>) => {
  let last = 0
  for (const seq of rows.keys()) if (seq > last) last = seq
  return last
}
