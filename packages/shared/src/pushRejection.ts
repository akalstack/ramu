import type { PushRejection } from './types'

/** Git's wording when the remote branch has commits the local one lacks. */
export function isNonFastForwardPush(message: string): boolean {
  return /non-fast-forward|\(fetch first\)|Updates were rejected because the (tip of your current branch is behind|remote contains work)/i.test(
    message,
  )
}

/** The plain sentence for a rejected push, in the host's English; the apps translate it with t(). */
export const PUSH_REJECTED_TEXT = {
  behind:
    'The branch on the remote has new commits, so your push was not accepted. Nothing was pushed and no replies were sent.',
  conflicts:
    'The remote branch has new commits that conflict with yours. Nothing was changed, pushed or replied. Resolve it in the thread or Changes, or reply without pushing.',
} as const

/**
 * The rejection behind a send, from the host's result (current hosts) or from its raw error (older hosts, which
 * throw Git's text), so both ends of an older/newer pair behave the same.
 */
export function pushRejectionOf(outcome: { pushRejected?: PushRejection } | Error | string): PushRejection | null {
  if (typeof outcome === 'object' && !(outcome instanceof Error)) return outcome.pushRejected ?? null
  const text = outcome instanceof Error ? outcome.message : (outcome as string)
  return isNonFastForwardPush(text) ? { reason: 'behind', details: text } : null
}
