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
