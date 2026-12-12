// What the person did on pull requests in one day, from the Git host's timelines: the ones they authored (pushed
// commits to), reviewed or approved. A daily worklog routine drafts its entries from this, so nobody has to remember
// which pull requests they touched.
import type { PullRequestTimelineEvent } from './types/forge'

export type PullRequestRole = 'authored' | 'reviewed' | 'approved' | 'commented'

export interface PullRequestDay {
  number: number
  title: string
  url: string
  branch: string
  roles: PullRequestRole[]
  /** The first and last thing the person did on it that day, as epoch milliseconds. */
  firstAt: number
  lastAt: number
  /** Issue keys (PROJ-123) in the title or branch, for the tracker the worklog goes to. */
  issueKeys: string[]
}

const ISSUE_KEY = /\b[A-Z][A-Z0-9]{1,9}-\d{1,7}\b/g

/** The issue keys a pull request names in its title or branch, in order, once each. */
export function issueKeysOf(...texts: readonly string[]): string[] {
  const keys: string[] = []
  for (const text of texts)
    for (const match of text.toUpperCase().replace(/_/g, '-').matchAll(ISSUE_KEY))
      if (!keys.includes(match[0])) keys.push(match[0])
  return keys
}

/** The person's own activity on each pull request within `[from, to)`, newest work last; untouched ones are left out. */
export function pullRequestDay(
  pullRequests: readonly {
    number: number
    title: string
    url: string
    headBranch: string
    author: string | null
    timeline: readonly PullRequestTimelineEvent[]
  }[],
  viewer: string | null,
  from: number,
  to: number,
): PullRequestDay[] {
  if (!viewer) return []
  const me = viewer.toLowerCase()
  const days: PullRequestDay[] = []
  for (const pr of pullRequests) {
    const mine = pr.timeline.filter((event) => event.actor?.toLowerCase() === me && event.at >= from && event.at < to)
    const roles = new Set<PullRequestRole>()
    for (const event of mine) {
      if (event.kind === 'commit' || event.kind === 'force-pushed' || event.kind === 'ready') roles.add('authored')
      else if (event.kind === 'review') roles.add(event.verdict === 'approved' ? 'approved' : 'reviewed')
      else if (event.kind === 'comment') roles.add('commented')
    }
    // Commits made earlier but pushed today read as the author's day only through their own events.
    if (!roles.size) continue
    if (pr.author?.toLowerCase() === me && !roles.has('authored') && roles.has('commented')) roles.add('authored')
    days.push({
      number: pr.number,
      title: pr.title,
      url: pr.url,
      branch: pr.headBranch,
      roles: [...roles],
      firstAt: Math.min(...mine.map((event) => event.at)),
      lastAt: Math.max(...mine.map((event) => event.at)),
      issueKeys: issueKeysOf(pr.title, pr.headBranch),
    })
  }
  return days.sort((a, b) => a.firstAt - b.firstAt)
}
