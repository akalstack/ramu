import type { MessageOrigin } from '../types/agent'

/**
 * Ramu's own messages to an agent whose news the person already sees elsewhere, by title. They are written for the
 * agent, so the transcript leaves them out:
 * - Background commands that ended: their own rows say so.
 * - A tool run after approval, or declined: the approval card shows the person's decision.
 * - The person took over a thread: they did it themselves.
 * - Checks passed after a push, a pull request merged: the pull request chip shows it.
 * The compaction of an idle thread draws no message either; its divider says it.
 * Everything else, and any title not listed, shows as one line: a thread Ramu started, an overlap with another thread,
 * failing checks or review comments on a pull request, a deploy that failed, a site answering again, a test device
 * given back, a part of a request that conflicts, a tool that did not run, older messages cleared, a move into a new
 * project and the first message of a thread started for a pull request.
 */
const ELSEWHERE: ReadonlySet<string> = new Set([
  'Background commands ended',
  'Background commands ended: {0} failed',
  '{0} ran after approval',
  '{0} was declined',
  'You took over {0}; it no longer reports here',
  'Checks passed after the push of {0}',
  'Pull request {0} was merged',
])

/**
 * Whether the transcript draws a message Ramu sent: a routine's always (its words are the person's), the compaction of
 * an idle thread never (its divider says it), and the rest only when it brings news the person sees nowhere else.
 */
export function ramuMessageShown(from: Extract<MessageOrigin, { kind: 'ramu' }>): boolean {
  if (from.routine) return true
  if (from.compaction) return false
  return !ELSEWHERE.has(from.title)
}
