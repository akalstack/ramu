import type { ArtifactInfo, ArtifactKind } from '../artifacts'
import { byPlace, type CursorPage, type Place } from '../cursorPager'
import { matchesWords, searchWords } from '../listView'
import type { TaskPullRequestOther } from '../types/forge'

/**
 * What a project's (a chat's) panel lists of the threads it started, read from the host a page at a time: a device
 * holds only the newest finished threads, and what the older ones made belongs in the list too.
 */

/** The threads a list is about, as `DoneFilter` names them; one thread alone when `chat` started none. */
export interface WorkScope {
  /** Absent on a host other than the chat's own. */
  chat?: string
  /** Threads that chats on other hosts started here. */
  roots?: string[]
}

export type WorkPullState = TaskPullRequestOther['state']
export type WorkPullChecks = NonNullable<TaskPullRequestOther['checks']>

export interface WorkPullFilter {
  query?: string
  state?: WorkPullState
  checks?: WorkPullChecks
  repository?: string
}

/** What is known of a linked pull request before its row is made. */
export interface LinkedPull {
  url: string
  number: number
  title: string
  state: WorkPullState
  checks?: WorkPullChecks | null
  updatedAt: number
  threadId: string
  threadTitle: string
}

export interface WorkPull {
  pullRequest: TaskPullRequestOther
  threadId: string
  threadTitle: string
  updatedAt: number
}

/** The values the whole list has, for its filters. */
export interface WorkPullValues {
  states: WorkPullState[]
  checks: WorkPullChecks[]
  repositories: string[]
}

/** How many a filter leaves, still open and merged or closed. */
export interface WorkPullCounts {
  open: number
  done: number
}

export interface WorkPullPage extends CursorPage<WorkPull> {
  /** How many the list holds, narrowed or not. */
  total: number
  values: WorkPullValues
  /** Absent from a host before 1.2.0. */
  counts?: WorkPullCounts
}

export interface WorkArtifactFilter {
  query?: string
  kind?: ArtifactKind
  pinned?: boolean
}

export interface WorkArtifactValues {
  /** Whether some are pinned and some are not, so choosing the pinned ones means something. */
  pinned: boolean
  kinds: ArtifactKind[]
}

export interface WorkArtifactPage extends CursorPage<ArtifactInfo> {
  total: number
  values: WorkArtifactValues
}

/** `owner/name` of a pull request's repository, from its address on any of the services. */
export function pullRepository(url: string): string {
  const path = URL.canParse(url) ? new URL(url).pathname : ''
  return path.replace(/\/(?:-\/merge_requests|pulls?|pull-requests|pullrequest)\/\d+.*$/, '').replace(/^\/+/, '')
}

/** Checks say something only while a pull request is open, as on its row. */
const checksOf = (pull: Pick<LinkedPull, 'state' | 'checks'>) => (pull.state === 'open' ? pull.checks : undefined)

/** Above every time there is, so some rows come first in a list ordered by time. */
const FIRST = 1e14

/** The open ones first, then the latest updated. */
export const pullPlace = (pull: Pick<LinkedPull, 'url' | 'state' | 'updatedAt'>): Place => ({
  at: pull.updatedAt + (pull.state === 'open' ? FIRST : 0),
  id: pull.url,
})

/** The pinned ones first, then the latest changed, as on the Artifacts page. */
export const artifactPlace = (artifact: Pick<ArtifactInfo, 'id' | 'pinned' | 'changedAt'>): Place => ({
  at: artifact.changedAt + (artifact.pinned ? FIRST : 0),
  id: artifact.id,
})

const STATES: readonly WorkPullState[] = ['open', 'merged', 'closed']
const CHECKS: readonly WorkPullChecks[] = ['failure', 'pending', 'success']

/** Those of `pulls` a filter leaves, in the list's order, each once, and the values the whole list has. */
export function listWorkPulls<T extends LinkedPull>(
  pulls: readonly T[],
  filter: WorkPullFilter,
): { listed: T[]; total: number; values: WorkPullValues; counts: WorkPullCounts } {
  // The thread that comes first keeps one that several link.
  const once = [...new Map([...pulls].reverse().map((pull) => [pull.url, pull])).values()]
  const words = searchWords(filter.query ?? '')
  const listed = once.filter(
    (pull) =>
      (!filter.state || pull.state === filter.state) &&
      (!filter.checks || checksOf(pull) === filter.checks) &&
      (!filter.repository || pullRepository(pull.url) === filter.repository) &&
      matchesWords(`${pull.title} #${pull.number} ${pullRepository(pull.url)} ${pull.threadTitle}`, words),
  )
  const open = listed.filter(({ state }) => state === 'open').length
  return {
    listed: listed.sort((a, b) => byPlace(pullPlace(a), pullPlace(b))),
    total: once.length,
    counts: { open, done: listed.length - open },
    values: {
      states: STATES.filter((state) => once.some((pull) => pull.state === state)),
      checks: CHECKS.filter((checks) => once.some((pull) => checksOf(pull) === checks)),
      repositories: [...new Set(once.map((pull) => pullRepository(pull.url)))].filter(Boolean).sort(),
    },
  }
}
