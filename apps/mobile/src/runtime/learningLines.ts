import type { LearningJob } from '@ramu/shared/types'
import type { TranslationValues } from '@ramu/shared/i18n'
import { learningLine, reviewsForTurn, type LearningCounts, type LearningLine } from '@ramu/shared/learningReviews'
import { insertRows, turnPlaces } from './turnPlaces'
import type { TranscriptItem } from './types'

type Say = (text: string, values?: TranslationValues) => string

/** "2 notes · 1 new skill · 1 updated skill", leaving out what is zero. */
export function learningCounts(counts: LearningCounts, say: Say): string {
  return [
    counts.notes === 1 ? say('1 note') : counts.notes ? say('{0} notes', { 0: counts.notes }) : '',
    counts.newSkills === 1
      ? say('1 new skill')
      : counts.newSkills
        ? say('{0} new skills', { 0: counts.newSkills })
        : '',
    counts.updatedSkills === 1
      ? say('1 updated skill')
      : counts.updatedSkills
        ? say('{0} updated skills', { 0: counts.updatedSkills })
        : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The one line a thread shows under the turn a review learned from. */
export function learningLineText(line: LearningLine, say: Say): string {
  switch (line.state) {
    case 'saved':
      return say('Learned {0}', { 0: learningCounts(line.saved, say) })
    case 'proposed':
      return say('Ramu can save {0}', { 0: learningCounts(line.waiting, say) })
    case 'undone':
      return say('Learning undone')
  }
}

/** What Undo reports: how many saved items it left alone because they changed after the review saved them. */
export function undoneText(kept: number, say: Say): string {
  if (!kept) return say('Undone')
  return kept === 1
    ? say('Undone. 1 item changed since, so it was kept.')
    : say('Undone. {0} items changed since, so they were kept.', { 0: kept })
}

/**
 * Places each review of this session under the work it learned from, by the rule the desktop uses (`reviewsForTurn`), so
 * it stays there as later messages arrive. Left out: one with nothing to show, and one whose turn is not in the thread
 * because it was cleared away or is not read yet. Those of the turn at work wait until it is done, as its changes do.
 */
export function withLearningLines(
  rows: TranscriptItem[],
  jobs: readonly LearningJob[],
  sessionId: string | null | undefined,
  working: boolean,
  /** The thread's items the rows were folded from. */
  items: readonly TranscriptItem[],
): TranscriptItem[] {
  const shown = jobs.filter((job) => job.sessionId === sessionId && learningLine(job))
  if (!sessionId || !shown.length) return rows
  const places = turnPlaces(items, rows)
  const slots = new Map<number | null, TranscriptItem[]>()
  for (const { key, sequences } of places.turns)
    for (const job of reviewsForTurn(shown, sessionId, sequences)) {
      const at = places.before(key, job.seq)
      if (at === null && working) continue
      const line: TranscriptItem = {
        kind: 'learning',
        id: `learning-${job.id}`,
        jobId: job.id,
        line: learningLine(job)!,
      }
      slots.set(at, [...(slots.get(at) ?? []), line])
    }
  return slots.size ? insertRows(rows, slots) : rows
}
