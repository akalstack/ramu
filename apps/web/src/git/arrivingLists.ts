import {
  followIssueList,
  followPullRequestLists,
  settledIssueList,
  settledPullRequestLists,
} from '@ramu/shared/listParts'
import type { IssueList, IssueState } from '@ramu/shared/issues'
import type { RepositoryPullRequests } from '@ramu/shared/types'
import type { QueryKey } from '@tanstack/react-query'
import { queryClient } from '../dataQueries'
import { queryInvokerFor } from './hostQuery'

/**
 * Shows a list in its query as its parts arrive. The query keeps the age it had until the whole list is here, a read
 * that stops part way leaves what arrived without its marks, and a newer read or a change stops this one.
 */
async function arriving<List>(
  queryKey: QueryKey,
  signal: AbortSignal,
  settled: (list: List) => List,
  follow: (following: { kept: List | undefined; show: (list: List) => void; stopped: () => boolean }) => Promise<List>,
): Promise<List> {
  const before = queryClient.getQueryState<List>(queryKey)
  const show = (list: List) => {
    if (!signal.aborted) queryClient.setQueryData(queryKey, list, { updatedAt: before?.dataUpdatedAt ?? 0 })
  }
  const settle = () => {
    const partial = queryClient.getQueryData<List>(queryKey)
    if (partial) queryClient.setQueryData(queryKey, settled(partial), { updatedAt: before?.dataUpdatedAt ?? 0 })
  }
  signal.addEventListener('abort', settle, { once: true })
  try {
    return await follow({ kept: before?.data, show, stopped: () => signal.aborted })
  } catch (error) {
    if (!signal.aborted) settle()
    throw error
  } finally {
    signal.removeEventListener('abort', settle)
  }
}

/** Every repository's pull requests on `host`, each shown as it answers. */
export function readPullRequestLists(
  host: string,
  { queryKey, signal }: { queryKey: QueryKey; signal: AbortSignal },
  includeClosed: boolean,
  force: boolean,
): Promise<RepositoryPullRequests[]> {
  const call = queryInvokerFor(host)
  return arriving<RepositoryPullRequests[]>(queryKey, signal, settledPullRequestLists, (following) =>
    followPullRequestLists({
      ...following,
      part: (after) => call('forge.allPullRequestsPart', includeClosed, force && after === null, after),
      whole: () => call('forge.allPullRequests', includeClosed, force),
    }),
  )
}

/** `host`'s issues, each tracker's shown as it answers. */
export function readIssueList(
  host: string,
  { queryKey, signal }: { queryKey: QueryKey; signal: AbortSignal },
  filter: { state: IssueState | 'all'; limit: number },
  force: boolean,
): Promise<IssueList> {
  const call = queryInvokerFor(host)
  return arriving<IssueList>(queryKey, signal, settledIssueList, (following) =>
    followIssueList({
      ...following,
      part: (after) => call('issues.listPart', filter, force && after === null, after),
      whole: () => call('issues.list', filter, force),
    }),
  )
}
