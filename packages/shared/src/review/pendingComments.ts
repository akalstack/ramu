// Comments a person left on a thread's diff that go with their next message, read the same way on the desktop and the
// phone: which ones wait, where each sits in words, and the block of lines a long-press then a tap picks.
import type { ChangeReview, ReviewComment } from '../types/review'
import type { TranslationValues } from '../i18n'

export interface PendingComments {
  review: ChangeReview
  ids: string[]
}

/** Unsent review comments for a chat, newest run first; a comment taken off the message stays on the diff. */
export function pendingComments(reviews: readonly ChangeReview[], sessionId: string): PendingComments[] {
  return reviews
    .filter((review) => review.sessionId === sessionId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((review) => ({
      review,
      ids: review.comments.filter((c) => c.state === 'draft' && c.readyToSend !== false).map((c) => c.id),
    }))
    .filter((group) => group.ids.length > 0)
}

/** How many comments wait across every run. */
export const pendingCount = (groups: readonly PendingComments[]) => groups.reduce((n, group) => n + group.ids.length, 0)

/** Where a comment sits as English source text for `t()`: "Line 301", "Lines 12–18", or "Old line 7" for a removed line. */
export function commentPlace(
  side: 'old' | 'new',
  line: number,
  endLine: number,
  scope?: ReviewComment['scope'],
): { source: string; values?: TranslationValues } {
  if (scope === 'file') return { source: 'File' }
  const range = endLine !== line
  const values = { 0: range ? `${line}–${endLine}` : String(line) }
  if (side === 'old') return { source: range ? 'Old lines {0}' : 'Old line {0}', values }
  return { source: range ? 'Lines {0}' : 'Line {0}', values }
}

export interface LinePick {
  side: 'old' | 'new'
  line: number
}

/**
 * The lines a comment covers when a person long-pressed `anchor` and then tapped `end`. A block stays on one side of the
 * diff, so a tap on the other side comments on that line alone.
 */
export function commentRange(
  anchor: LinePick | null,
  end: LinePick,
): { side: 'old' | 'new'; line: number; endLine: number } {
  if (!anchor || anchor.side !== end.side) return { side: end.side, line: end.line, endLine: end.line }
  return { side: end.side, line: Math.min(anchor.line, end.line), endLine: Math.max(anchor.line, end.line) }
}

/**
 * The `reviews.sendComments` calls that send waiting comments with a message: one per run, with the typed words, files
 * and context on the first, so the agent gets them in one request.
 */
export function commentSends<A, C>(
  groups: readonly { reviewId: string; ids: string[] }[],
  note: string,
  attachments: A[],
  context: C[],
): { reviewId: string; ids: string[]; note: string; attachments: A[]; context: C[] }[] {
  return groups.map((group, at) => ({
    reviewId: group.reviewId,
    ids: group.ids,
    note: at === 0 ? note : '',
    attachments: at === 0 ? attachments : [],
    context: at === 0 ? context : [],
  }))
}
