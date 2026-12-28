import type { TranscriptItem } from './types'

/** A message the person wrote, which always begins a row of its own; the ones agents send may fold into the work. */
const written = (item: TranscriptItem) => item.kind === 'user' && !item.from && !item.steered

/**
 * Where the turns a long thread draws begin in its items: early enough for its latest `shown` turns, and no later than
 * `held`, the item it began at before, so what is drawn never gets shorter under the reader. Rows are built from here
 * on, which keeps opening a thread as quick after a thousand turns as after ten. One turn more than asked for is kept,
 * so the page's own count (`turnPageStart`) still sees that there are earlier ones.
 */
export function latestTurnsStart(items: readonly TranscriptItem[], shown: number, held?: string): number {
  let turns = 0
  let start = 0
  for (let at = items.length - 1; at > 0; at--)
    if (written(items[at]!) && ++turns > shown) {
      start = at
      break
    }
  if (!start || held === undefined) return start
  // Looked for from the cut on back: a thread that only grew holds it just before.
  for (let at = start; at >= 0; at--) if (items[at]!.id === held) return at
  return start
}
