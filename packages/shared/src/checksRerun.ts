import type { ChecksRerun } from './types'

/** Words for what came of asking to run failed checks again. Each is a catalog sentence, as in `MERGE_WAIT`. */
export const CHECKS_RERUN = {
  waiting: 'Re-runs when the current run finishes.',
  restarted: 'The failed checks are running again.',
  running: 'Checks are already running again.',
  passed: 'No check is failing any more, so nothing was re-run.',
  none: 'No checks failed on the latest commit.',
  nothing: 'That run left nothing to re-run.',
  cancelled: 'Stopped waiting. Nothing was re-run.',
  closed: 'The pull request is no longer open, so nothing was re-run.',
  moved: 'New commits arrived, so the older checks were not re-run.',
  elsewhere: 'These checks come from another service. Re-run them there: {0}.',
  servicePage: 'These checks can only be re-run on their own page: {0}.',
  partial: '{0} of {1} runs restarted. The service refused the rest: {2}',
  unreadable: 'The checks could not be read. Try again in a moment.',
  expired: 'Ramu stopped waiting after 7 days. Try again to keep waiting.',
  account: 'The account for this repository changed. Check it, then try again.',
  checkout: 'This thread’s checkout is gone. Re-run the checks from the pull request’s page.',
} as const

/** How a card's row names the state of a re-run, and how strongly. */
export function checksRerunLabel(rerun: ChecksRerun): { text: string; tone: 'ok' | 'bad' | 'muted' } {
  if (rerun.state === 'waiting') return { text: 'Waiting for checks', tone: 'muted' }
  if (rerun.state === 'done') return { text: 'Done', tone: 'ok' }
  if (rerun.state === 'cancelled') return { text: 'Dismissed', tone: 'muted' }
  // Nothing went wrong when the checks belong to someone else: they just cannot be re-run from here.
  return rerun.checks?.length ? { text: 'Not re-run', tone: 'muted' } : { text: 'Failed', tone: 'bad' }
}
