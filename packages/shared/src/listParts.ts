// Lists a host reads from outside services arrive in parts, so what has answered shows while a slow service is still
// being read. These follow the parts to the end, the same way on every device.
import { isUnknownMethodError } from './chat/bulkModelChange'
import type { IssueList, IssueListPart, TrackedIssue } from './issues'
import type { PullRequestListsPart, RepositoryPullRequests } from './types'

interface Following<List, Part> {
  /** Asks the host for the part after `after`. */
  part: (after: string | null) => Promise<Part>
  /** Asks a host too old to send parts for the whole list. */
  whole: () => Promise<List>
  /** What this device shows now, which stays for what is still being read. */
  kept: List | undefined
  /** Shows the list so far. Not called for the whole list, which is the answer. */
  show: (list: List) => void
  /** Whether a newer read or a change made this one worthless; nothing more is shown or asked then. */
  stopped?: () => boolean
}

async function follow<List, Part extends { next: string | null }>(
  { part, whole, show, stopped }: Omit<Following<List, Part>, 'kept'>,
  listOf: (part: Part) => List,
): Promise<List> {
  let after: string | null = null
  for (;;) {
    let next: Part
    try {
      next = await part(after)
    } catch (error) {
      if (after === null && isUnknownMethodError(error)) return whole()
      throw error
    }
    const list = listOf(next)
    if (next.next === null || stopped?.()) return list
    show(list)
    after = next.next
  }
}

/**
 * Reads every repository's pull requests, showing each repository as it answers. One still being read keeps the rows
 * this device had for it, marked `reading`; the answer is exactly what the host listed at the end.
 */
export function followPullRequestLists(
  options: Following<RepositoryPullRequests[], PullRequestListsPart>,
): Promise<RepositoryPullRequests[]> {
  const got = new Map<string, RepositoryPullRequests>()
  const kept = new Map(options.kept?.map((entry) => [entry.repoId, entry]))
  return follow(options, ({ order, repositories, next }) => {
    for (const entry of repositories) got.set(entry.repoId, entry)
    const listed = order.flatMap((id) => got.get(id) ?? [])
    if (next === null) return listed
    const here = new Set(order)
    const shown = listed.map((entry) => {
      const before = entry.reading && !entry.pullRequests.length ? kept.get(entry.repoId) : undefined
      return before ? { ...before, reading: true } : entry
    })
    // Repositories found by a search leave the page only once the search says so.
    return [...shown, ...[...kept.values()].filter((entry) => entry.outside && !here.has(entry.repoId))]
  })
}

/** Reads the issue list, showing each tracker's issues as they arrive; one still being read keeps those shown now. */
export function followIssueList(options: Following<IssueList, IssueListPart>): Promise<IssueList> {
  return follow(options, ({ list, next }) => {
    if (next === null || !options.kept) return list
    const reading = new Set(list.reading?.map((tracker) => tracker.id))
    const issues = new Map<string, TrackedIssue>(list.issues.map((issue) => [issue.id, issue]))
    for (const issue of options.kept.issues)
      if (reading.has(issue.tracker) && !issues.has(issue.id)) issues.set(issue.id, issue)
    const named = <T extends { id: string }>(now: T[], before: T[]) => [
      ...new Map([...before, ...now].map((entry) => [entry.id, entry])).values(),
    ]
    return {
      ...list,
      available: list.available || options.kept.available,
      trackers: named(list.trackers, options.kept.trackers),
      projects: named(list.projects, options.kept.projects),
      issues: [...issues.values()].sort((a, b) => b.updatedAt - a.updatedAt),
      total: Math.max(list.total, issues.size),
      // What shows ends where it did until every tracker has answered.
      ...(options.kept.next === undefined ? {} : { next: options.kept.next }),
    }
  })
}

/** The list without its marks of what is still being read, for when a read stopped before its end. */
export const settledPullRequestLists = (list: RepositoryPullRequests[]): RepositoryPullRequests[] =>
  list.some((entry) => entry.reading) ? list.map(({ reading: _reading, ...entry }) => entry) : list
export const settledIssueList = ({ reading: _reading, ...list }: IssueList): IssueList => list
