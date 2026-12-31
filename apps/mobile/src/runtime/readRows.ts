import { useSyncExternalStore } from 'react'
import { listsWithNewerRead } from '@ramu/shared/pullRequests'
import type { PullRequestSummary, RepositoryPullRequests } from '@ramu/shared/types'

/** A pull request as its own screen read it. */
interface ReadRow {
  host: string
  pr: PullRequestSummary
  viewer: string | null
  /** When that read began. */
  at: number
}

/** A list is read again within minutes, so only the last few screens can know more than it. */
const KEPT = 50

let rows: readonly ReadRow[] = []
const listeners = new Set<() => void>()

/** What pull request screens on this phone read, for the lists and counts that were read before them. */
export const readRows = {
  subscribe: (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  all: () => rows,
  add(row: ReadRow): void {
    rows = [row, ...rows.filter((other) => other.host !== row.host || other.pr.url !== row.pr.url)].slice(0, KEPT)
    for (const listener of listeners) listener()
  },
}

export const useReadRows = () => useSyncExternalStore(readRows.subscribe, readRows.all, readRows.all)

/** One host's lists, whose read began at `listedAt`, with what its pull requests' own screens read after that. */
export const listsWithReads = (
  lists: RepositoryPullRequests[],
  read: readonly ReadRow[],
  host: string,
  listedAt: number,
): RepositoryPullRequests[] =>
  read
    .filter((row) => row.host === host && row.at > listedAt)
    .reduce((now, { pr, viewer }) => listsWithNewerRead(now, pr, viewer), lists)
