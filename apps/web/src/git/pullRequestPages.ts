import { useEffect, useState } from 'react'
import { createLoadMore, type LoadMore } from '@ramu/shared/loadMore'
import {
  pageState,
  readMorePullRequests,
  withMorePullRequests,
  type MorePullRequests,
} from '@ramu/shared/pullRequestPages'
import type { RepositoryPullRequests } from '@ramu/shared/types'
import { queryInvokerFor } from './hostQuery'

type Pager = LoadMore<RepositoryPullRequests[], MorePullRequests>

/** One Load more per host and list, kept while the window is open so leaving the page keeps the pages read. */
const pagers = new Map<string, Pager>()

function pagerFor(host: string, includeClosed: boolean): Pager {
  const key = `${host}\n${includeClosed}`
  let pager = pagers.get(key)
  if (!pager) {
    const state = pageState(includeClosed)
    pager = createLoadMore((base, extra) =>
      readMorePullRequests(base, extra, state, (requests) => queryInvokerFor(host)('forge.pullRequestPage', requests)),
    )
    pagers.set(key, pager)
  }
  return pager
}

/**
 * Load more for each host's pull request list: the repositories with the pages added after their first page, and the
 * one action that reads the next page of every repository on every host. A new first page (a refresh or the timer)
 * reads the pages reached again behind what is shown.
 */
export function usePullRequestPages(
  lists: readonly { host: { id: string }; data?: RepositoryPullRequests[] }[],
  includeClosed: boolean,
) {
  const hostKey = lists.map(({ host }) => host.id).join('\n')
  const listed = lists.map(({ host }) => pagerFor(host.id, includeClosed))
  const [, setTick] = useState(0)
  useEffect(() => {
    const stops = hostKey
      .split('\n')
      .filter(Boolean)
      .map((host) => pagerFor(host, includeClosed).subscribe(() => setTick((tick) => tick + 1)))
    return () => stops.forEach((stop) => stop())
  }, [hostKey, includeClosed])
  // Each new first page reads the pages reached again; the same page asks nothing. Skip rebasing while a refresh
  // returned repository errors (such as a rate limit) so extra pages are not re-requested into the same limit, and
  // while repositories are still being read.
  useEffect(() => {
    lists.forEach(({ data }, index) => {
      if (data && !data.some((repo) => repo.error || repo.reading)) void listed[index]!.rebase(data)
    })
  })
  const states = listed.map((pager) => pager.getState())
  const state = pageState(includeClosed)
  return {
    /** Each host's repositories with what Load more added, in the order of `lists`. */
    repositories: lists.map(({ data }, index) =>
      data ? withMorePullRequests(data, states[index]!.extra, state) : undefined,
    ),
    loading: states.some((entry) => entry.loading),
    error: states.find((entry) => entry.error)?.error ?? null,
    loadMore: () => Promise.all(lists.map(({ data }, index) => (data ? listed[index]!.more(data) : Promise.resolve()))),
  }
}
