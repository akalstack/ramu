import type { PullRequestFile } from '@ramu/shared/types'
import { headMoved } from '@ramu/shared/pullRequests'

export interface FilesRead {
  files: PullRequestFile[]
  more: boolean
  /** The head commit the files were read at; an older host names none. */
  head?: string
}

/**
 * The reads of one pull request's files, in the order they were asked for. The diff under review never changes by
 * itself: a read of a newer head only names it (`offer`), and Load (`load`) is what replaces the diff. An answer older
 * than one already taken is dropped, and anything asked during a load joins it.
 */
export function filesReads(
  ask: () => Promise<FilesRead | null>,
  on: {
    shown: () => FilesRead | null
    show: (read: FilesRead | null) => void
    /** The newest head the service was seen at. */
    head: (head: string) => void
  },
) {
  let asked = 0
  let taken = 0
  let loading: Promise<void> | null = null
  const next = async (take: (read: FilesRead | null) => void) => {
    const turn = ++asked
    const read = await ask()
    if (turn < taken) return
    taken = turn
    if (read?.head) on.head(read.head)
    take(read)
  }
  return {
    offer: () =>
      loading ??
      next((read) => {
        const shown = on.shown()
        if (!(shown?.files.length && headMoved(shown.head, read?.head))) on.show(read)
      }),
    load: () => (loading ??= next(on.show).finally(() => (loading = null))),
  }
}
