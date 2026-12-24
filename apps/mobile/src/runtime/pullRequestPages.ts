import { useEffect, useState } from 'react'
import { createLoadMore, type LoadMore } from '@ramu/shared/loadMore'
import {
  pageState,
  readMorePullRequests,
  withMorePullRequests,
  type MorePullRequests,
} from '@ramu/shared/pullRequestPages'
import type { PullRequestPage, PullRequestPageRequest, RepositoryPullRequests } from '@ramu/shared/types'

type Pager = LoadMore<RepositoryPullRequests[], MorePullRequests>
type ReadPages = (host: string, requests: PullRequestPageRequest[]) => Promise<PullRequestPage[]>

/** One Load more per host and list, kept while the app runs so leaving the tab keeps the pages read. */
const pagers = new Map<string, Pager>()

function pagerFor(host: string, closed: boolean, read: ReadPages): Pager {
  const key = `${host}\n${closed}`
  let pager = pagers.get(key)
  if (!pager) {
    const state = pageState(closed)
    pager = createLoadMore((base, extra) =>
      readMorePullRequests(base, extra, state, (requests) => read(host, requests)),
    )
    pagers.set(key, pager)
  }
  return pager
}

/**
 * Load more for each host's pull request list, as on the desktop: the repositories with the pages added after their
 * first page, and the one action that reads the next page of every repository on every host. A new first page (a
 * refresh or coming back to the tab) reads the pages reached again behind what is shown.
 */
export function usePullRequestPages(
  lists: Record<string, RepositoryPullRequests[] | undefined>,
  closed: boolean,
  read: ReadPages,
) {
  const hosts = Object.keys(lists)
  const hostKey = hosts.join('\n')
  const [, setTick] = useState(0)
  useEffect(() => {
    const stops = hostKey
      .split('\n')
      .filter(Boolean)
      .map((host) => pagerFor(host, closed, read).subscribe(() => setTick((tick) => tick + 1)))
    return () => stops.forEach((stop) => stop())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable
  }, [hostKey, closed])
  // Each new first page reads the pages reached again; the same page asks nothing. Skip rebasing while a refresh
  // returned repository errors (such as a rate limit) so extra pages are not re-requested into the same limit.
  useEffect(() => {
    for (const [host, base] of Object.entries(lists))
      if (base && !base.some((repo) => repo.error || repo.reading)) void pagerFor(host, closed, read).rebase(base)
  })
  const state = pageState(closed)
  const states = hosts.map((host) => pagerFor(host, closed, read).getState())
  return {
    /** Each host's repositories with what Load more added. */
    repositories: Object.fromEntries(
      hosts.map((host, index) => {
        const base = lists[host]
        return [host, base ? withMorePullRequests(base, states[index]!.extra, state) : undefined]
      }),
    ) as Record<string, RepositoryPullRequests[] | undefined>,
    loading: states.some((entry) => entry.loading),
    error: states.find((entry) => entry.error)?.error ?? null,
    loadMore: () =>
      Promise.all(
        hosts.map((host) => {
          const base = lists[host]
          return base ? pagerFor(host, closed, read).more(base) : Promise.resolve()
        }),
      ),
  }
}
