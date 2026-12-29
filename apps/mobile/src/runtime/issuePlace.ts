import { issueLinkOf } from '@ramu/shared/browserLinks'
import { issueSearchUnsupported, mergedIssueRows, type IssueList, type IssueRow } from '@ramu/shared/issues'

/** One host's list as this phone last read it. */
export type HostIssueList = { host: string; list: IssueList; at: number }
export type FoundIssue = { row: IssueRow; at: number }

const sameIssue = (url: string) => {
  const key = issueLinkOf(url)?.key
  return (other: string) => other === url || (!!key && issueLinkOf(other)?.key === key)
}

/** The issue at `url` in the lists this phone has, as the newest of each host's says it, with every host's work on it. */
export function issueInLists(lists: readonly HostIssueList[], url: string): FoundIssue | null {
  const same = sameIssue(url)
  const newest = new Map<string, HostIssueList>()
  for (const entry of lists) {
    const issues = entry.list.issues.filter((issue) => same(issue.url))
    const before = newest.get(entry.host)
    const better = !before || (issues.length && !before.list.issues.length) || (!!issues.length && entry.at > before.at)
    if (better) newest.set(entry.host, { ...entry, list: { ...entry.list, issues } })
  }
  const [row] = mergedIssueRows([...newest.values()])
  if (!row) return null
  return { row, at: Math.max(...[...newest.values()].flatMap(({ list, at }) => (list.issues.length ? [at] : []))) }
}

/**
 * Looks for the issue at `url` with the online hosts' own search, taking the first that has it. Null when every host
 * answered without it; it fails with the reason when one could not look.
 */
export async function searchIssue(
  hosts: readonly string[],
  search: (host: string, term: string) => Promise<IssueList>,
  url: string,
): Promise<IssueRow | null> {
  const link = issueLinkOf(url)
  if (!link || !hosts.length) return null
  let failure: Error | null = null
  const failed = (reason: unknown) => {
    // A host too old to search has nothing to say about the issue.
    if (!issueSearchUnsupported(reason)) failure ??= reason instanceof Error ? reason : new Error(String(reason))
  }
  const found = await new Promise<IssueRow | null>((resolve) => {
    void Promise.all(
      hosts.map((host) =>
        search(host, link.term).then((list) => {
          const row = issueInLists([{ host, list, at: 0 }], url)?.row
          if (row) return resolve(row)
          const error = list.errors.find((entry) => (link.trackers as string[]).includes(entry.tracker))
          if (error) failed(error.message)
        }, failed),
      ),
    ).then(() => resolve(null))
  })
  if (!found && failure) throw failure
  return found
}
