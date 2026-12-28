import { agentReadable } from '@ramu/shared/chat/visibleMessage'
import type { PullRequestInfo, QueuedMessage } from '@ramu/shared/types'

/** What makes each kind of feedback pointless while its pull request is still open. */
const failing = (pr: PullRequestInfo) => pr.checks.some((check) => check.state === 'failure')
const allFinished = (pr: PullRequestInfo) =>
  pr.checks.length > 0 && !pr.checks.some((check) => check.state === 'failure' || check.state === 'pending')
const SETTLED: Record<string, (pr: PullRequestInfo) => boolean> = {
  'Failing checks on {0}': allFinished,
  'Stopped fixing checks on {0}': allFinished,
  // Blocked or behind still says the branches merge; unknown says nothing.
  'Merge conflict on {0}': (pr) => !!pr.mergeable && pr.mergeable !== 'conflicts' && pr.mergeable !== 'unknown',
  'Removed from the merge queue: {0}': () => false,
  'Merge did not happen on {0}': () => false,
  'Merge on hold: {0}': (pr) => !pr.draft && !!pr.mergeable && !['behind', 'unknown'].includes(pr.mergeable),
  'Checks passed on {0}': failing,
}

/**
 * The pull request a queued message is about, when Ramu queued it by itself and may take it back. A message a person
 * asked for, wrote, edited or is editing is theirs, as are review comments.
 */
export function feedbackUrl(message: QueuedMessage): string | null {
  const { from } = message
  if (from?.kind !== 'ramu' || !Object.hasOwn(SETTLED, from.title)) return null
  if (message.chosen || message.held || message.sending) return null
  if (from.detail !== undefined && from.detail !== agentReadable(message.text).slice(0, 20_000)) return null
  return from.values?.['0'] ?? null
}

/** Whether feedback about `pr` no longer applies: it merged or closed, or what it reports has cleared. */
export const feedbackSettled = (message: QueuedMessage, pr: PullRequestInfo): boolean =>
  pr.state !== 'open' || (message.from?.kind === 'ramu' && !!SETTLED[message.from.title]?.(pr))
