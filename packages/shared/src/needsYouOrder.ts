// The one order Needs you lists what waits on the person in, most urgent first, and the one count of it, so the rail
// badge, the page and a thread's Next waiting always agree, on the desktop and the phone.
import type { BriefRow } from './needsYou'
import { adjacentItem } from './navigation'
import { placeOfReason, type NeedsYouReason } from './needsYouReasons'

/** A group of Needs you, in the order the list and the page draw them. */
export type NeedsYouPlace =
  'questions' | 'approvals' | 'goals' | 'held' | 'learning' | 'stranded' | 'failed' | 'reviews' | 'other' | 'reminders'

export const NEEDS_YOU_ORDER: readonly NeedsYouPlace[] = [
  'questions',
  'approvals',
  'goals',
  'held',
  'learning',
  'stranded',
  'failed',
  'reviews',
  'other',
  'reminders',
]

/** The English heading of each group, translated where it is drawn. */
export const NEEDS_YOU_PLACE_TITLES: Record<NeedsYouPlace, string> = {
  questions: 'Questions',
  approvals: 'Approvals',
  goals: 'Goals',
  held: 'Held by cleanup',
  learning: 'Learning reviews',
  stranded: 'Stuck on an offline host',
  failed: 'Failed',
  reviews: 'Reviews waiting',
  other: 'Other',
  reminders: 'Reminders',
}

/**
 * The triage inbox's groups in Needs you, in order: what asks for a decision, what broke,
 * and what is ready for the person to review.
 */
export type TriageGroup = 'decide' | 'failed' | 'review'

export const TRIAGE_ORDER: readonly TriageGroup[] = ['decide', 'failed', 'review']

export const TRIAGE_TITLES: Record<TriageGroup, string> = {
  decide: 'Decide',
  failed: 'Failed',
  review: 'Ready for review',
}

/**
 * Where each place goes. Questions, approvals and sign-ins, threads cleanup held (keep, push or discard),
 * learning reviews waiting for Apply, goals at their turn limit, host resource actions and due reminders ask for a decision.
 * Failures and threads stuck on an offline host are broken. Pull requests waiting on the person
 * are ready for review.
 */
export const TRIAGE_OF_PLACE: Record<NeedsYouPlace, TriageGroup> = {
  questions: 'decide',
  approvals: 'decide',
  goals: 'decide',
  held: 'decide',
  learning: 'decide',
  other: 'decide',
  reminders: 'decide',
  failed: 'failed',
  stranded: 'failed',
  reviews: 'review',
}

/** The places of a group, in the one Needs you order. */
export const placesOf = (group: TriageGroup) => NEEDS_YOU_ORDER.filter((place) => TRIAGE_OF_PLACE[place] === group)

/** Where a thread's row goes: what it asks, its failure, its pull request, its stopped goal, or a host's memory. */
export function placeOfRow(row: BriefRow): NeedsYouPlace {
  if (row.kind === 'failure') return 'failed'
  if (row.kind === 'pull-request') return 'reviews'
  if (row.kind === 'low-memory' || row.kind === 'low-disk' || row.kind === 'overloaded') return 'other'
  switch (row.blocker.kind) {
    case 'question':
      return 'questions'
    case 'approval':
    case 'connector':
      return 'approvals'
    case 'turn-limit':
      return 'goals'
  }
}

/**
 * What waits on the person, each item once, as the badge counts it: thread rows plus held threads, waiting learning
 * reviews, stranded threads and due reminders.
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

/** Sorts a thread's reasons most urgent first. */
export const byUrgency = (a: NeedsYouReason, b: NeedsYouReason) =>
  placeRank(placeOfReason(a)) - placeRank(placeOfReason(b))

/** A thread that waits on the person, on the host it lives on. */
export interface WaitingThread {
  host: string
  taskId: string
  /** It is a chat (`isConversation`), so what leads to it calls it one. */
  chat?: boolean
  /** The thread's title, when known, for hover tooltips. */
  title?: string
  /** When the thread started waiting (ms since epoch), so oldest waiting goes first within a group. */
  waitingSince?: number
  /** Everything it needs from the person, most urgent first; never empty for a thread Needs you counts. */
  reasons?: NeedsYouReason[]
}

const threadKey = (thread: WaitingThread) => `${thread.host}:${thread.taskId}`

/** How far down Needs you a place is: Decide, then Failed, then Ready for review, each in the one order. */
const placeRank = (place: NeedsYouPlace) =>
  TRIAGE_ORDER.indexOf(TRIAGE_OF_PLACE[place]) * NEEDS_YOU_ORDER.length + NEEDS_YOU_ORDER.indexOf(place)

/**
 * The threads Needs you's items are about, in the order Needs you draws them (Decide, Failed, Ready for review,
 * each in Needs you's one order) and each once under its most urgent item. Within a place, oldest waiting goes first
 * when `waitingSince` is supplied; an item no thread can be opened for (a host's memory) is left out by the caller.
 */
export function waitingThreads(items: readonly (WaitingThread & { place: NeedsYouPlace })[]): WaitingThread[] {
  const seen = new Set<string>()
  const reasonsOf = new Map<string, NeedsYouReason[]>()
  for (const item of items) {
    const key = threadKey(item)
    reasonsOf.set(key, [...(reasonsOf.get(key) ?? []), ...(item.reasons ?? [])])
  }
  return [...items]
    .sort((a, b) => {
      const byPlace = placeRank(a.place) - placeRank(b.place)
      if (byPlace !== 0) return byPlace
      if (a.waitingSince !== undefined && b.waitingSince !== undefined && a.waitingSince !== b.waitingSince) {
        return a.waitingSince - b.waitingSince
      }
      return 0
    })
    .flatMap(({ host, taskId, chat, title, waitingSince }) => {
      const key = threadKey({ host, taskId })
      if (seen.has(key)) return []
      seen.add(key)
      const reasons = reasonsOf.get(key)!.sort(byUrgency)
      return [
        {
          host,
          taskId,
          ...(chat ? { chat } : {}),
          ...(title ? { title } : {}),
          ...(waitingSince !== undefined ? { waitingSince } : {}),
          ...(reasons.length ? { reasons } : {}),
        },
      ]
    })
}

/**
 * The step from the thread on screen to the next one that waits on the person: whether the one on screen still waits,
 * how many others do (and how many of those are chats), and which of them comes next. Next skips the current thread
 * and wraps back to the first waiting thread after the end, or, once the current thread was dealt with, picks the one
 * that moved up into its place (`lastIndex`, where it was last seen in `order`).
 */
export function nextWaiting(
  order: readonly WaitingThread[],
  current: WaitingThread | null,
  lastIndex: number | null = null,
): { waits: boolean; others: number; chats: number; next: WaitingThread | null } {
  const key = current ? threadKey(current) : null
  const at = key === null ? -1 : order.findIndex((thread) => threadKey(thread) === key)
  const others = order.filter((_, index) => index !== at)
  const id = adjacentItem(others.map(threadKey), key, 1, at >= 0 ? at : lastIndex, { wrap: true })
  return {
    waits: at >= 0,
    others: others.length,
    chats: others.filter((thread) => thread.chat).length,
    next: others.find((thread) => threadKey(thread) === id) ?? null,
  }
}

/** What Next says on mobile: how many others wait on the person, named threads, chats or both, as they are. */
export function nextWaitingPhrase(others: number, chats: number): { text: string; values?: Record<string, number> } {
  if (chats === 0)
    return others === 1
      ? { text: 'Next: 1 thread needs you' }
      : { text: 'Next: {0} threads need you', values: { 0: others } }
  if (chats === others)
    return others === 1
      ? { text: 'Next: 1 chat needs you' }
      : { text: 'Next: {0} chats need you', values: { 0: others } }
  return { text: 'Next: {0} chats and threads need you', values: { 0: others } }
}

/** Compact pill label on desktop: how many other threads need you ("1 needs you · Next", "2 need you · Next"). */
export function nextWaitingCompactPhrase(others: number): { text: string; values?: Record<string, number> } {
  return others === 1 ? { text: '1 needs you · Next' } : { text: '{0} need you · Next', values: { 0: others } }
}
