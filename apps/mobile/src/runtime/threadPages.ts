// A thread is held from some row on, with where that copy stands (`TranscriptPosition`): what is older is read as the
// person goes back to it. The copy saved on the phone is bounded, and one file holds its rows and its position, so a
// position never claims rows that are not there. No React Native imports, so Node tests cover it.
import type { AgentEvent } from '@ramu/shared/types'
import type { TranscriptPage, TranscriptPosition } from '@ramu/shared/transcriptPage'

type Rows = ReadonlyMap<number, AgentEvent>
type Row = { seq: number; event: AgentEvent }

/** What the phone saves of one thread, from the start of a turn. */
const SAVED_ROWS = 600
const SAVED_CHARS = 600_000
/** A last turn longer than this is not saved: writing and reading it would cost more than asking for it again. */
const MOST_CHARS = 1_500_000
/** How many threads keep a saved page: more than anyone goes back to between two starts of the app. */
export const SAVED_PAGES = 24

export interface SavedPage {
  version: 1
  position: TranscriptPosition
  rows: Row[]
}

/** The newest turns of `rows` to save, or null when there is nothing worth it. */
export function pageToSave(rows: Rows, position: TranscriptPosition): SavedPage | null {
  const held = [...rows]
    .filter(([seq]) => seq >= position.from)
    .sort(([a], [b]) => a - b)
    .map(([seq, event]) => ({ seq, event }))
  let start = -1
  let chars = 0
  for (let at = held.length - 1; at >= 0; at--) {
    chars += JSON.stringify(held[at]!.event).length
    if (start >= 0 && (held.length - at > SAVED_ROWS || chars > SAVED_CHARS)) break
    if (chars > MOST_CHARS) return null
    if (held[at]!.event.kind === 'user') start = at
  }
  if (start < 0) return null
  const from = start === 0 ? position.from : held[start]!.seq
  return {
    version: 1,
    position: { ...position, from, complete: position.complete && start === 0 },
    rows: held.slice(start),
  }
}

/** A saved page as it was written, or null for one cut short, or written by another version of the app. */
export function readSavedPage(text: string | null): SavedPage | null {
  try {
    const page = JSON.parse(text ?? 'null') as SavedPage | null
    const { cursor, mark, from } = page?.position ?? {}
    return page?.version === 1 &&
      Array.isArray(page.rows) &&
      Number.isSafeInteger(cursor) &&
      Number.isSafeInteger(from) &&
      typeof mark === 'string'
      ? page
      : null
  } catch {
    return null
  }
}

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

type Item = { id: string; kind: string }

/**
 * The rows drawn for a thread held from its later turns on: `built`, after the older ones already on screen. Those stay
 * for whoever is reading them, until their own page is read.
 */
export function afterEarlier<T extends Item>(shown: readonly T[] | undefined, built: T[]): T[] {
  const first = built.findIndex((item) => item.kind === 'user')
  const at = first < 0 || !shown ? -1 : shown.findIndex((item) => item.id === built[first]!.id)
  if (at <= first) return built
  const apart = new Map(built.slice(0, first).map((item) => [item.id, item]))
  const earlier = shown!.slice(0, at).map((item) => {
    const now = apart.get(item.id)
    apart.delete(item.id)
    return now ?? item
  })
  return [...apart.values(), ...earlier, ...built.slice(first)]
}
