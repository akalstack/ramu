import type { OneRead } from '@ramu/shared/pullRequestOpening'
import type { PullRequestList, PullRequestSummary } from '@ramu/shared/types'

export interface PullRequestAnswer {
  /** The row to show; absent when this answer has none, and what is shown then stays or goes as `one` says. */
  pr?: PullRequestSummary
  /** The repository's list, with the pull request in it when it was read alone. */
  list?: PullRequestList
  one: OneRead
}

/** Nothing said yet about the one pull request: what a screen opens on. */
export const UNREAD: OneRead = { data: undefined, fresh: false, reading: true, error: null }

const withRow = (list: PullRequestList | null, one: PullRequestList): PullRequestList => {
  if (!list) return one
  return {
    ...list,
    pullRequests: [...list.pullRequests, ...one.pullRequests],
    threads: { ...list.threads, ...one.threads },
    resolving: { ...list.resolving, ...one.resolving },
  }
}

/**
 * Reads a pull request from its repository's open list and, when that lacks it, by its link; that answer decides.
 * `listed` says the kept list has it, so its link is asked only if the new list does not. Gives back its row:
 * undefined when the service has none, null when it could not be asked.
 */
export async function readPullRequest(
  url: string,
  listed: boolean,
  list: () => Promise<PullRequestList>,
  one: () => Promise<PullRequestList>,
  answer: (answer: PullRequestAnswer) => void,
): Promise<PullRequestSummary | undefined | null> {
  let open: PullRequestList | null = null
  let settled = false
  const rowIn = (read: PullRequestList | null) => read?.pullRequests.find((entry) => entry.url === url)
  const alone = async () => {
    try {
      const data = await one()
      const pr = data.pullRequests[0]
      // The list came with it meanwhile, and is the newer word.
      if (!settled)
        answer({
          ...(pr ? { pr, list: withRow(open, data) } : {}),
          one: { data, fresh: true, reading: false, error: null },
        })
      return data.availability === 'ready' ? pr : null
    } catch (error) {
      // The list may still have it; until that has been read this is no answer.
      await listRead
      if (!settled) answer({ one: { data: undefined, fresh: false, reading: false, error } })
      return null
    }
  }
  let failure: unknown = null
  const listRead = list().then(
    (read) => {
      open = read
      settled = !!rowIn(read)
    },
    (error: unknown) => {
      failure = error
    },
  )
  const early = listed ? null : alone()
  await listRead
  const row = rowIn(open)
  if (row) {
    answer({ pr: row, list: open!, one: { data: undefined, fresh: false, reading: false, error: null } })
    return row
  }
  // The host did not answer for a pull request already shown: reading it alone would only fail the same way.
  if (failure && listed) {
    answer({ one: { data: undefined, fresh: false, reading: false, error: failure } })
    return null
  }
  return early ?? alone()
}
