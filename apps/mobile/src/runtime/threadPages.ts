// A thread is held from some row on, with where that copy stands (`TranscriptPosition`): what is older is read as the
// person goes back to it. The copy saved on the phone is bounded, and one file holds its rows and its position, so a
// position never claims rows that are not there. No React Native imports, so Node tests cover it.
import type { AgentEvent } from '@ramu/shared/types'
import type { TranscriptPosition } from '@ramu/shared/transcriptPage'

type Row = { seq: number; event: AgentEvent }

/** What the phone saves of one thread. A longer last turn would cost more to write and read than to ask for again. */
export const SAVED_LIMITS = { rows: 600, chars: 600_000, most: 1_500_000 }
/** How many threads keep a saved page: more than anyone goes back to between two starts of the app. */
export const SAVED_PAGES = 24

export interface SavedPage {
  version: 1
  position: TranscriptPosition
  rows: Row[]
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
