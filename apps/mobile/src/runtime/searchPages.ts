import { useEffect, useState } from 'react'
import { doneOrder, type DoneCursor } from '@ramu/shared/doneThreads'
import { mergedPages } from '@ramu/shared/paging'
import type { Task } from '@ramu/shared/types'
import { withArchivedPage, type ArchivedHostPages, type ArchivedRow } from './archivedThreads'

/** What each host that answers has read of a search, and how many it has left. */
type Pages = Record<string, ArchivedHostPages>

/** Where a host's next finished threads start. */
export const nextDoneCursor = (pages: ArchivedHostPages | undefined): DoneCursor | null => {
  const last = pages?.tasks.at(-1)
  return last ? { doneAt: last.doneAt!, id: last.id } : null
}

/**
 * The finished threads every host found, newest first, without those this phone holds, which the search lists itself.
 * A host's older row waits until the others are read that far down.
 */
export function doneRows(pages: Readonly<Pages>, holds: (hostId: string, taskId: string) => boolean): ArchivedRow[] {
  return mergedPages(
    Object.entries(pages).map(([hostId, held]) => ({
      items: held.tasks.map((task) => ({ key: `${hostId}:${task.id}`, hostId, task })),
      next: held.remaining > 0 ? 'more' : null,
    })),
    (a, b) => doneOrder(a.task, b.task),
  ).filter((row) => !holds(row.hostId, row.task.id))
}

/**
 * Threads the hosts find for a search, a page at a time from every host that has more. `hosts` names those that
 * answer, joined by commas; an empty `query` asks nothing.
 */
export function useSearchPages(
  query: string,
  hosts: string,
  read: (hostId: string, held: ArchivedHostPages | undefined) => Promise<{ tasks: Task[]; remaining: number }>,
) {
  const [found, setFound] = useState<{ query: string; pages: Pages }>({ query: '', pages: {} })
  const [loading, setLoading] = useState(false)
  const ask = (ids: readonly string[], held: Pages) =>
    Promise.all(
      ids.map((hostId) =>
        read(hostId, held[hostId]).then(
          (page) => ({ hostId, page }),
          // A host too old for this search finds none, and one that fails can be asked again.
          () => null,
        ),
      ),
    )
  useEffect(() => {
    if (!query || !hosts) return
    let alive = true
    const timer = setTimeout(() => {
      void ask(hosts.split(','), {}).then((answers) => {
        if (!alive) return
        let pages: Pages = {}
        for (const answer of answers) if (answer) pages = withArchivedPage(pages, answer.hostId, answer.page, true)
        setFound({ query, pages })
      })
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a search is asked once per query and set of hosts
  }, [query, hosts])
  // What answers an earlier search never shows under a newer one.
  const pages = query && found.query === query ? found.pages : {}
  const left = Object.keys(pages).filter((hostId) => pages[hostId]!.remaining > 0 && hosts.split(',').includes(hostId))
  return {
    pages,
    more: left.length > 0,
    loading,
    loadMore: () => {
      if (loading || !left.length) return
      setLoading(true)
      void ask(left, pages)
        .then((answers) =>
          setFound((current) => {
            if (current.query !== query) return current
            let next = current.pages
            for (const answer of answers) if (answer) next = withArchivedPage(next, answer.hostId, answer.page, false)
            return { query, pages: next }
          }),
        )
        .finally(() => setLoading(false))
    },
  }
}
