// The one order Needs you lists what waits on the person in, most urgent first, and the one count of it, so the rail
// badge, the list beside the page and the page itself always agree, on the desktop and the phone.
import type { BriefRow } from './needsYou'

/** A group of Needs you, in the order the list and the page draw them. */
export type NeedsYouPlace =
  | 'questions'
  | 'approvals'
  | 'held'
  | 'stranded'
  | 'incidents'
  | 'pages'
  | 'failed'
  | 'reviews'
  | 'other'
  | 'reminders'
  | 'quiet'

export const NEEDS_YOU_ORDER: readonly NeedsYouPlace[] = [
  'questions',
  'approvals',
  'held',
  'stranded',
  'incidents',
  'pages',
  'failed',
  'reviews',
  'other',
  'reminders',
  'quiet',
]

/** The English heading of each group, translated where it is drawn. */
export const NEEDS_YOU_PLACE_TITLES: Record<NeedsYouPlace, string> = {
  questions: 'Questions',
  approvals: 'Approvals',
  held: 'Held by cleanup',
  stranded: 'Stuck on an offline host',
  incidents: 'Live apps down',
  pages: 'Pinned pages',
  failed: 'Failed',
  reviews: 'Reviews waiting',
  other: 'Other',
  reminders: 'Reminders',
  quiet: 'Gone quiet',
}

/** Where a thread's row goes: what it asks, its failure, its pull request, or the rest (goals and memory). */
export function placeOfRow(row: BriefRow): NeedsYouPlace {
  if (row.kind === 'failure') return 'failed'
  if (row.kind === 'pull-request') return 'reviews'
  if (row.kind === 'low-memory') return 'other'
  switch (row.blocker.kind) {
    case 'question':
      return 'questions'
    case 'approval':
    case 'connector':
      return 'approvals'
    case 'verification-failed':
      return 'failed'
    default:
      return 'other'
  }
}

/**
 * What waits on the person, each item once, as the badge counts it: thread rows plus held threads, stranded threads,
 * live incidents, what pinned pages raised, due reminders and what has gone quiet. What Learned holds is counted on its own tab.
 */
export function needsYouCount(counts: Partial<Record<NeedsYouPlace, number>>): number {
  return NEEDS_YOU_ORDER.reduce((total, place) => total + (counts[place] ?? 0), 0)
}

/** Thread rows by group, in the order drawn. */
export function rowsByPlace(rows: readonly BriefRow[]): Record<NeedsYouPlace, BriefRow[]> {
  const groups = Object.fromEntries(NEEDS_YOU_ORDER.map((place) => [place, [] as BriefRow[]])) as Record<
    NeedsYouPlace,
    BriefRow[]
  >
  for (const row of rows) groups[placeOfRow(row)].push(row)
  return groups
}
