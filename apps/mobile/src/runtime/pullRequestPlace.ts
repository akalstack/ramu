import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import type { RepositoryPullRequests } from '@ramu/shared/types'

export type PullRequestPlace = { computer: string; project: string; repoId: string; url: string }

/** Where a host lists the pull request a link names, for Ramu's own view of it; null when it lists none. */
export function pullRequestPlace(
  repositories: readonly RepositoryPullRequests[] | null | undefined,
  computer: string,
  url: string,
): PullRequestPlace | null {
  const key = pullRequestLinkKey(url)
  if (!key) return null
  for (const repo of repositories ?? []) {
    const found = repo.pullRequests.find((pr) => pullRequestLinkKey(pr.url) === key)
    if (found) return { computer, project: repo.projectId, repoId: repo.repoId, url: found.url }
  }
  return null
}
