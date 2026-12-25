import type { LearningJob } from '@ramu/shared/types'
import { joinTurnMemory, learnedInTurn } from '@ramu/shared/chat/memoryRow'
import { learningLine, reviewsForTurn } from '@ramu/shared/learningReviews'
import { seqOf, turnPlaces } from './turnPlaces'
import type { TranscriptItem } from './types'

type MemoryItem = Extract<TranscriptItem, { kind: 'memory' }>

/** One row object for the same notes and reviews each time the rows are folded, so the screen does not draw it again. */
const rowsMade = new WeakMap<
  object,
  { notes: readonly MemoryItem[]; learned: readonly LearningJob[]; row: MemoryItem }
>()
const same = (a: readonly unknown[], b: readonly unknown[]) =>
  a.length === b.length && a.every((one, at) => one === b[at])

/** The one row of what `notes` and `learned` name, one of which holds something. */
function rowOf(notes: readonly MemoryItem[], learned: LearningJob[]): MemoryItem {
  if (notes.length === 1 && !learned.length) return notes[0]!
  const first = notes[0] ?? learned[0]!
  const known = rowsMade.get(first)
  if (known && same(known.notes, notes) && same(known.learned, learned)) return known.row
  const row: MemoryItem = {
    kind: 'memory',
    // Named by its first part, so it stays open as notes and reviews join it.
    id: notes[0]?.id ?? `learned-${learned[0]!.id}`,
    ...joinTurnMemory(notes),
    // Work the agent carried on by itself has no message of its own.
    request: notes.find((note) => note.request)?.request ?? '',
    learned,
  }
  rowsMade.set(first, { notes, learned, row })
  return row
}

/**
 * Gives each turn one memory row where its work ended: the notes it used and saved and what was learned from it, by the
 * rule the desktop uses (`reviewsForTurn`), so it stays there as later messages arrive. A review that waits for the
 * person is a row of its own under it. Left out: a review with nothing to show, and one whose turn is not in the thread
 * because it was cleared away or is not read yet. Those of the turn at work wait until it is done, as its changes do.
 */
export function withMemoryRows(
  rows: TranscriptItem[],
  jobs: readonly LearningJob[],
  sessionId: string | null | undefined,
  working: boolean,
  /** The thread's items the rows were folded from. */
  items: readonly TranscriptItem[],
): TranscriptItem[] {
  const shown = sessionId ? jobs.filter((job) => job.sessionId === sessionId && learningLine(job)) : []
  if (!shown.length && !items.some((item) => item.kind === 'memory')) return rows
  const places = turnPlaces(items, rows)
  const slots = new Map<number | null, { notes: MemoryItem[]; jobs: LearningJob[] }>()
  const slot = (key: number, end: number) => {
    const at = places.before(key, end)
    if (!slots.has(at)) slots.set(at, { notes: [], jobs: [] })
    return slots.get(at)!
  }
  for (const turn of places.turns) {
    for (const item of turn.items) if (item.kind === 'memory') slot(turn.key, seqOf(item) ?? Infinity).notes.push(item)
    if (sessionId)
      for (const job of reviewsForTurn(shown, sessionId, turn.sequences)) slot(turn.key, job.seq).jobs.push(job)
  }
  if (working) slots.delete(null)
  const placed = (at: number | null): TranscriptItem[] => {
    const held = slots.get(at)
    if (!held) return []
    const { learned, waiting } = learnedInTurn(held.jobs)
    return [
      ...(held.notes.length || learned.length ? [rowOf(held.notes, learned)] : []),
      ...waiting.map((job): TranscriptItem => ({
        kind: 'learning',
        id: `learning-${job.id}`,
        jobId: job.id,
        line: learningLine(job)!,
      })),
    ]
  }
  return [...rows.flatMap((row, at) => [...placed(at), ...(row.kind === 'memory' ? [] : [row])]), ...placed(null)]
}
