import { holdsTurn } from './chat/conversationLoad'
import type { AgentEvent } from './types'

type Row = { seq: number; event: AgentEvent }

/** Where a client's copy of a thread stands, to go on from. It is only ever kept together with the rows it is about. */
export interface TranscriptPosition {
  /** The thread's change counter when these rows were read. */
  cursor: number
  /** Names the rows that were there then, so a copy of turns since removed or replaced is noticed. */
  mark: string
  /** The first row held; what is older is read when it is asked for. */
  from: number
  /** Nothing is older than `from`. */
  complete: boolean
}

/** What `agent.page` answers. */
export interface TranscriptPage extends TranscriptPosition {
  /** The newest page, in place of what the client holds; otherwise only the rows that changed. */
  reset: boolean
  /** On a reset: what the client holds is of this same conversation, only too far behind to be brought up to date. */
  same?: boolean
  lastSeq: number
  revision: number
  events: Row[]
  /** Rows older than `from` that count now: requests still open, helpers still at work, the message queue. */
  apart: Row[]
}

export interface PageRequest {
  /** What the client holds, to be given only what changed since. */
  held?: Omit<TranscriptPosition, 'complete'>
  /** Reads the rows before those held instead; `wide` reads a larger part, for a search through all of them. */
  before?: 'page' | 'wide'
}

/** More reads than the longest turn needs; a host that never reached its start would otherwise never let this end. */
const MAX_PAGES = 100

/**
 * Reads what a client needs to show a thread: what changed since `held`, or its newest page. A page that begins inside
 * a turn is followed back to where that turn starts, and with `reach` back to the first row the reader had, so what is
 * being read stays.
 */
export async function readPage(
  read: (request: PageRequest) => Promise<TranscriptPage>,
  held: TranscriptPosition | undefined,
  reach = Infinity,
): Promise<TranscriptPage> {
  const page = await read(held ? { held: positionSent(held) } : {})
  if (!page.reset) return page
  let whole = page
  for (let reads = 0; reads < MAX_PAGES && !whole.complete; reads++) {
    if (holdsTurn(whole.events.map((row) => row.event)) && (!page.same || whole.from <= reach)) break
    const earlier = await read({ held: positionSent(whole), before: whole.from > reach ? 'wide' : 'page' })
    // Turns were removed meanwhile: what came is the newest page as it is now.
    whole = earlier.reset ? earlier : withEarlier(whole, earlier)
  }
  return whole
}

/** `page` with the rows before it, keeping its own position: whatever changed since is read from there. */
export const withEarlier = (page: TranscriptPage, earlier: TranscriptPage): TranscriptPage => ({
  ...page,
  from: earlier.from,
  complete: earlier.complete,
  events: [...earlier.events, ...page.events],
  apart: earlier.apart,
})

export const positionSent = ({ cursor, mark, from }: TranscriptPosition) => ({ cursor, mark, from })

export const positionOf = ({ cursor, mark, from, complete }: TranscriptPosition): TranscriptPosition => ({
  cursor,
  mark,
  from,
  complete,
})

type Rows = ReadonlyMap<number, AgentEvent>

/**
 * The rows of `page` to write over `held`: a changed row older than what is held is left for when it is read, unless it
 * is one of those held apart, and what is held apart already is not written again.
 */
export function rowsToApply(page: TranscriptPage, held: Rows | undefined): Row[] {
  if (page.reset) return [...page.apart, ...page.events]
  return [
    ...page.apart.filter(({ seq }) => !held?.has(seq)),
    ...page.events.filter(({ seq }) => seq >= page.from || held?.has(seq)),
  ]
}

/** How much of a thread a device saves, in rows and characters, and the largest last turn worth saving. */
export interface SavedLimits {
  rows: number
  chars: number
  most: number
}

/** The newest whole turns of `rows` to save on a device, with where they stand; null when there is nothing worth it. */
export function pageToSave(
  rows: Rows,
  position: TranscriptPosition,
  limits: SavedLimits,
): { position: TranscriptPosition; rows: Row[] } | null {
  const seqs = [...rows.keys()].filter((seq) => seq >= position.from).sort((a, b) => a - b)
  let start = -1
  let chars = 0
  for (let at = seqs.length - 1; at >= 0; at--) {
    const event = rows.get(seqs[at]!)!
    chars += JSON.stringify(event).length
    if (start >= 0 && (seqs.length - at > limits.rows || chars > limits.chars)) break
    if (chars > limits.most) return null
    if (event.kind === 'user') start = at
  }
  if (start < 0) return null
  return {
    position: {
      ...position,
      from: start === 0 ? position.from : seqs[start]!,
      complete: position.complete && start === 0,
    },
    rows: seqs.slice(start).map((seq) => ({ seq, event: rows.get(seq)! })),
  }
}
