import type { MessageOrigin } from '../types/agent'

/**
 * Ramu's own messages to an agent whose news the person already sees elsewhere, by title. They are written for the
 * agent, so the transcript leaves them out unless the person asks for Ramu's messages from the thread's menu:
 * - Landing steps (a conflict, failed checks, a landing that stopped, CI failing after landing, a revert): the Deliver
 *   card shows each one.
 * - Background commands that ended: their own rows say so.
 * - A tool run after approval, or declined: the approval card shows the person's decision.
 * - The person took over a thread: they did it themselves.
 * - Checks passed after a push, a pull request merged: the pull request chip shows it.
 * The compaction of an idle thread draws no message either; its divider says it.
 * Everything else, and any title not listed, shows as one line: a thread Ramu started, an overlap with another thread,
 * failing checks or review comments on a pull request, a deploy that failed, a site answering again, a test device
 * given back, a part of a request that conflicts, a tool that did not run, older messages cleared, a move into a new
 * project and the first message of a thread started for a pull request, a revert, a rebase or checks set-up.
 */
const ELSEWHERE: ReadonlySet<string> = new Set([
  'Merging main conflicts',
  'Fixing a merge conflict with {0} · {1}',
  'Checks failed before merging into main',
  'Landing: checks failed, sent back to fix',
  'Could not merge into main',
  'Landing stopped, sent back to fix',
  'CI failed on {0} after landing',
  'You reverted this thread’s landing',
  'Background commands ended',
  'Background commands ended: {0} failed',
  '{0} ran after approval',
  '{0} was declined',
  'You took over {0}; it no longer reports here',
  'Checks passed after the push of {0}',
  'Pull request {0} was merged',
])

/** Where each device keeps whether threads show every message Ramu sent their agent; nothing kept means only news. */
export const RAMU_MESSAGES_KEY = 'ramu-messages'
export const RAMU_MESSAGES_SHOWN = 'shown'

/** Reads a saved choice: only Ramu's messages that bring news show unless this device asked for all of them. */
export const allRamuMessagesShown = (saved: string | null | undefined): boolean => saved === RAMU_MESSAGES_SHOWN

/**
 * Whether the transcript draws a message Ramu sent: a routine's always (its words are the person's), the compaction of
 * an idle thread never (its divider says it), and the rest when it brings news the person sees nowhere else, or when
 * they asked for all of Ramu's messages.
 */
export function ramuMessageShown(from: Extract<MessageOrigin, { kind: 'ramu' }>, all: boolean): boolean {
  if (from.routine) return true
  if (from.compaction) return false
  return all || !ELSEWHERE.has(from.title)
}
