// What a pull request's page shows while it is read: the pull request, loading, or why there is none. Kept lists are
// often older than the pull request, so only a finished answer about that one pull request may say there is none.
import { isUnknownMethodError } from '@ramu/shared/unknownMethod'
import type { ForgeAvailability, PullRequestList, PullRequestSummary } from './types'

export type PullRequestOpening =
  /** `failure`: the latest read failed, so what is shown can be older. */
  | { kind: 'shown'; pr: PullRequestSummary; failure: unknown }
  | { kind: 'loading' }
  /** The service was asked now and has no such pull request. */
  | { kind: 'missing' }
  /** The host has no account to ask the service with. */
  | { kind: 'unavailable'; availability: ForgeAvailability }
  | { kind: 'failed'; failure: unknown }

export interface OneRead {
  /** The latest answer about this one pull request, kept or new. */
  data: PullRequestList | undefined
  /** The answer came since the page opened, not from what was kept. */
  fresh: boolean
  /** Being read now, a retry included. */
  reading: boolean
  /** Why the latest read failed; null when it did not. */
  error: unknown
}

const isReady = (list: PullRequestList) => list.availability === 'ready'

/**
 * `known` is the pull request as any list, row or earlier read has it. It stays while it is read again and when that
 * fails; only the service saying it is gone takes it away.
 */
export function pullRequestOpening(known: PullRequestSummary | undefined, one: OneRead): PullRequestOpening {
  const answered = one.fresh && !one.reading && !one.error && one.data
  if (answered && isReady(answered) && !answered.pullRequests.length) return { kind: 'missing' }
  if (known) return { kind: 'shown', pr: known, failure: one.error ?? null }
  if (one.reading) return { kind: 'loading' }
  if (one.error) return { kind: 'failed', failure: one.error }
  if (answered && !isReady(answered)) return { kind: 'unavailable', availability: answered.availability }
  return { kind: 'loading' }
}

/**
 * The list of just the pull request `url` names. A host from before that call reads its whole list again, past its
 * cache, with the merged and closed ones.
 */
export async function readOnePullRequest(
  url: string,
  one: () => Promise<PullRequestList>,
  whole: () => Promise<PullRequestList>,
): Promise<PullRequestList> {
  try {
    return await one()
  } catch (error) {
    if (!isUnknownMethodError(error)) throw error
    const list = await whole()
    return { ...list, pullRequests: list.pullRequests.filter((pr) => pr.url === url) }
  }
}
