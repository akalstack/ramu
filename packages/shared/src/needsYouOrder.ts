// The one order Needs you lists what waits on the person in, most urgent first, and the one count of it, so the rail
// badge, the list beside the page and the page itself always agree, on the desktop and the phone.
import type { BriefRow } from './needsYou'

/** A group of Needs you, in the order the list and the page draw them. */
export type NeedsYouPlace =
  | 'questions'
  | 'approvals'
  | 'goals'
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
  'goals',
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
  goals: 'Goals',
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

/**
 * The triage inbox's groups on Waiting, in order. Every kind of item maps to one: what asks for a decision, what broke,
 * what is ready for the person to look at, and what has stalled.
 */
export type TriageGroup = 'decide' | 'failed' | 'review' | 'quiet'

export const TRIAGE_ORDER: readonly TriageGroup[] = ['decide', 'failed', 'review', 'quiet']

export const TRIAGE_TITLES: Record<TriageGroup, string> = {
  decide: 'Decide',
  failed: 'Failed',
  review: 'Ready for review',
  quiet: 'Gone quiet',
}

/**
 * Where each place goes. Questions, approvals and sign-ins, threads cleanup held (keep, push or discard), stopped goals
 * and a host low on memory (the rest) and due reminders all ask for a decision. Failures, threads stuck on an offline
 * host and live apps down are broken. Pull requests waiting on the person and what a pinned page raised are ready to
 * look at.
 */
export const TRIAGE_OF_PLACE: Record<NeedsYouPlace, TriageGroup> = {
  questions: 'decide',
  approvals: 'decide',
  goals: 'decide',
  held: 'decide',
  other: 'decide',
  reminders: 'decide',
  failed: 'failed',
  stranded: 'failed',
  incidents: 'failed',
  reviews: 'review',
  pages: 'review',
  quiet: 'quiet',
}

/** The places of a group, in the one Needs you order. */
export const placesOf = (group: TriageGroup) => NEEDS_YOU_ORDER.filter((place) => TRIAGE_OF_PLACE[place] === group)

/** Where a thread's row goes: what it asks, its failure, its pull request, its stopped goal, or a host's memory. */
export function placeOfRow(row: BriefRow): NeedsYouPlace {
  if (row.kind === 'failure') return 'failed'
  if (row.kind === 'pull-request') return 'reviews'
  if (row.kind === 'low-memory' || row.kind === 'low-disk') return 'other'
  switch (row.blocker.kind) {
    case 'question':
      return 'questions'
    case 'approval':
    case 'connector':
      return 'approvals'
    case 'verification-failed':
      return 'failed'
    case 'goal-blocked':
    case 'turn-limit':
      return 'goals'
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
