import type { TranslationValues } from './i18n'
import type { PullRequestWatchStatus } from './types'

type Fix = NonNullable<PullRequestWatchStatus['fixChecks']>

/** Where the fixing of a watched pull request's checks stands, as a translation key and its values. */
export function fixChecksText({ on, state, attempts, limit, reason }: Fix): {
  text: string
  values?: TranslationValues
} {
  if (!on) return { text: 'Off. Failing checks show here and wake no thread.' }
  if (state === 'gave-up')
    return reason === 'same-check'
      ? { text: 'Gave up: the same check kept failing. Choose Fix failing checks to try again.' }
      : { text: 'Gave up after {0} fixes. Choose Fix failing checks to try again.', values: { '0': attempts } }
  if (state === 'fixing') return { text: 'Fixing checks (fix {0} of {1})', values: { '0': attempts, '1': limit } }
  if (state === 'waiting')
    return { text: 'Waiting for green checks after fix {0} of {1}', values: { '0': attempts, '1': limit } }
  return { text: 'Watching checks' }
}

/** Where the handing over of review comments stands. */
export function addressReviewsText({ on, paused }: NonNullable<PullRequestWatchStatus['addressReviews']>): string {
  if (!on) return 'Off. New comments wake no thread.'
  return paused
    ? 'Paused for today: too many rounds. Choose Address review comments to continue.'
    : 'Watching for comments'
}
