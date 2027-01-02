import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { pullRequestService } from '@ramu/shared/forgeHosts'
import { pullRequestOpening, readOnePullRequest } from '@ramu/shared/pullRequestOpening'
import { throughDrops } from '@ramu/shared/throughDrops'
import type { PullRequestList, PullRequestSummary } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from './hostQuery'
import { keptPullRequestRead } from './keptPullRequests'
import { overviewRow, showInOverview } from './overviewRow'

/**
 * One pull request as its page shows it. The repository's open list and the Pull requests page have most of them; one
 * they lack (merged, further back than they go, opened a moment ago) is read by its link, and that answer decides.
 */
export function usePullRequestRead(host: string, taskId: string, repoId: string, url: string) {
  const call = queryInvokerFor(host)
  const rowIn = (list: PullRequestList | undefined) => list?.pullRequests.find((entry) => entry.url === url)

  // Set before a refetch that must skip the host's cache, such as after an action changed the pull request.
  const forceNext = useRef(false)
  const list = useQuery({
    queryKey: ipcQueryKeyOn(host, 'forge.pullRequests', taskId, repoId, false),
    queryFn: () => {
      const force = forceNext.current
      forceNext.current = false
      return throughDrops(() => call('forge.pullRequests', taskId, repoId, false, force))
    },
    ...keptPullRequestRead(host, 'forge.pullRequests', taskId, repoId, false),
    refetchInterval: () => (document.hasFocus() ? 60_000 : false),
  })
  const inOpen = rowIn(list.data)
  const one = useQuery({
    queryKey: ipcQueryKeyOn(host, 'forge.pullRequestByUrl', taskId, repoId, url),
    queryFn: () =>
      throughDrops(() =>
        readOnePullRequest(
          url,
          () => call('forge.pullRequestByUrl', taskId, repoId, url),
          () => call('forge.pullRequests', taskId, repoId, true, true),
        ),
      ),
    ...keptPullRequestRead(host, 'forge.pullRequestByUrl', taskId, repoId, url),
    // An open one the list has no room for changes as the listed ones do.
    refetchInterval: (query) => (rowIn(query.state.data)?.state === 'open' && document.hasFocus() ? 60_000 : false),
    enabled: !inOpen,
  })

  // The lists around the page say what it just read, at once and without a read of their own.
  const read = inOpen ? list : one
  const readRow = inOpen ?? rowIn(one.data)
  const readAt = read.dataUpdatedAt
  const readAs = read.data?.viewer ?? null
  useEffect(() => {
    if (readRow && readAt) showInOverview(host, readRow, readAt, readAs)
  }, [host, readRow, readAt, readAs])

  // The page it was opened from already lists it, so its header is here while it is read.
  const listed = inOpen ? undefined : overviewRow(host, url)
  // A list read again without it (merged since) must not take the page away while its own answer is on the way.
  const last = useRef<{ url: string; pr: PullRequestSummary } | null>(null)
  const known = inOpen ?? rowIn(one.data) ?? (last.current?.url === url ? last.current.pr : undefined) ?? listed?.pr
  const opening = pullRequestOpening(
    known,
    inOpen
      ? { data: undefined, fresh: false, reading: list.isFetching, error: list.error }
      : {
          data: one.data,
          fresh: one.isFetchedAfterMount,
          // Its own read failed, but the list may still have it.
          reading: one.isFetching || (!!one.error && !list.isFetchedAfterMount && list.isFetching),
          error: one.error,
        },
  )
  last.current = opening.kind === 'shown' ? { url, pr: opening.pr } : null

  /**
   * Reads it again and gives back its row: undefined when the service has none, null when it could not be asked.
   * `force` skips the host's cache, which a write through the host already cleared.
   */
  const reread = async (force: boolean): Promise<PullRequestSummary | undefined | null> => {
    forceNext.current = force
    const open = await list.refetch()
    const row = rowIn(open.data)
    if (row) return row
    const alone = await one.refetch()
    return alone.isSuccess ? rowIn(alone.data) : null
  }

  const source = one.data ?? listed?.repository
  return {
    opening,
    listed: list.data?.pullRequests ?? [],
    resolving: list.data?.resolving?.[url] ?? one.data?.resolving?.[url],
    threads: (inOpen ? list.data?.threads : (source?.threads ?? list.data?.threads))?.[url] ?? [],
    service: pullRequestService(url, list.data?.service ?? source?.service),
    viewer: list.data?.viewer ?? source?.viewer ?? null,
    reread,
    /** The host's list links the pull request's threads, so it alone is read after one is started. */
    rereadList: () => (inOpen ? list.refetch() : one.refetch()),
  }
}
