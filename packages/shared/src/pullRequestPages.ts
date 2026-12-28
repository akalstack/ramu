// Load more on the Pull requests page: the pages a host read after each repository's first page, merged into that
// host's list so every filter, group and search sees them as one list.
import type { ListState } from './listPages'
import type { PullRequestPage, PullRequestPageRequest, RepositoryPullRequests } from './types'

/** What Load more added to one host's list, by repository. */
export type MorePullRequests = Record<string, PullRequestPage>

/** The list's state Load more continues: the open list, or the merged and closed one. */
export const pageState = (includeClosed: boolean): ListState => (includeClosed ? 'closed' : 'open')

/**
 * The host's repositories with the pages Load more added: each repository's rows follow its first page (a row both
 * hold shows once, as the first page has it), and its cursor is the one the last page gave.
 */
export function withMorePullRequests(
  repositories: readonly RepositoryPullRequests[],
  more: MorePullRequests | null,
  state: ListState,
): RepositoryPullRequests[] {
  if (!more) return [...repositories]
  return repositories.map((repo) => {
    const page = more[repo.repoId]
    if (!page) return repo
    const listed = new Set(repo.pullRequests.map((pr) => pr.url))
    const { [state]: _replaced, ...others } = repo.more ?? {}
    return {
      ...repo,
      // One that changed between two pages is in both; it keeps its first place.
      pullRequests: [
        ...repo.pullRequests,
        ...page.pullRequests.filter((pr) => !listed.has(pr.url) && !!listed.add(pr.url)),
      ],
      threads: { ...page.threads, ...repo.threads },
      local: { ...page.local, ...repo.local },
      more: page.cursor ? { ...others, [state]: page.cursor } : others,
    }
  })
}

/** The next page of every repository whose `state` list continues. */
export const pullRequestPageRequests = (
  repositories: readonly RepositoryPullRequests[],
  state: ListState,
): PullRequestPageRequest[] =>
  repositories.flatMap((repo) => {
    const cursor = repo.more?.[state]
    return cursor ? [{ repoId: repo.repoId, cursor }] : []
  })

/** Adds a page each repository read to what Load more added before; a failed read keeps its cursor and its rows. */
export function addPullRequestPages(
  more: MorePullRequests | null,
  pages: readonly PullRequestPage[],
): MorePullRequests {
  const next: MorePullRequests = { ...more }
  for (const page of pages) {
    const before = next[page.repoId]
    if (page.error) {
      next[page.repoId] = before ? { ...before, error: page.error } : page
      continue
    }
    next[page.repoId] = {
      repoId: page.repoId,
      pullRequests: [...(before?.pullRequests ?? []), ...page.pullRequests],
      threads: { ...before?.threads, ...page.threads },
      local: { ...before?.local, ...page.local },
      cursor: page.cursor,
    }
  }
  return next
}

/**
 * Reads the next page of every repository of one host that has more, after `base` (its first page) and `more`. Throws
 * when every repository asked failed, so Load more names the reason; a list with nothing more returns as it was.
 */
export async function readMorePullRequests(
  base: readonly RepositoryPullRequests[],
  more: MorePullRequests | null,
  state: ListState,
  read: (requests: PullRequestPageRequest[]) => Promise<PullRequestPage[]>,
): Promise<MorePullRequests> {
  const requests = pullRequestPageRequests(withMorePullRequests(base, more, state), state)
  if (!requests.length) return more ?? {}
  const pages = await read(requests)
  const failed = pages.filter((page) => page.error)
  if (failed.length && failed.length === pages.length) throw new Error(failed[0]!.error)
  return addPullRequestPages(more, pages)
}

/** Whether any of these repositories' `state` lists has more to load. */
export const hasMorePullRequests = (repositories: readonly RepositoryPullRequests[], state: ListState) =>
  repositories.some((repo) => !!repo.more?.[state])

/** The repositories whose `state` list the host cannot page, with how many rows it holds. */
export const cappedPullRequestLists = (repositories: readonly RepositoryPullRequests[], state: ListState) =>
  repositories.flatMap((repo) => {
    const count = repo.capped?.[state]
    return count ? [{ repoName: repo.repoName, count }] : []
  })
