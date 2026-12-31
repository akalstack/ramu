import { listsWithNewerRead } from '@ramu/shared/pullRequests'
import type { PullRequestSummary, RepositoryPullRequests } from '@ramu/shared/types'
import { ipcQueryKeyOn, queryClient } from '../dataQueries'

/** A pull request as the Pull requests page last listed it, with its repository; undefined when it does not. */
export function overviewRow(
  host: string,
  url: string,
): { repository: RepositoryPullRequests; pr: PullRequestSummary } | undefined {
  for (const closed of [false, true])
    for (const repository of queryClient.getQueryData<RepositoryPullRequests[]>(
      ipcQueryKeyOn(host, 'forge.allPullRequests', closed),
    ) ?? []) {
      const pr = repository.pullRequests.find((entry) => entry.url === url)
      if (pr) return { repository, pr }
    }
  return undefined
}

/**
 * Gives the Pull requests page, its count and Needs you a pull request as its own page read it at `readAt`. A list read
 * after that knows better and stays as it is.
 */
export function showInOverview(host: string, pr: PullRequestSummary, readAt: number, viewer: string | null): void {
  for (const closed of [false, true]) {
    const queryKey = ipcQueryKeyOn(host, 'forge.allPullRequests', closed)
    const listedAt = queryClient.getQueryState(queryKey)?.dataUpdatedAt ?? 0
    if (listedAt > readAt) continue
    // It keeps its age: one row is newer, the rest is as old as it was.
    queryClient.setQueryData<RepositoryPullRequests[]>(
      queryKey,
      (lists) => lists && listsWithNewerRead(lists, pr, viewer),
      { updatedAt: listedAt },
    )
  }
}
