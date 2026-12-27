import { ARTIFACT_KINDS, type ArtifactKind } from '../artifacts'
import type { DoneFilter } from '../donePages'
import { threadMatches } from '../donePages'
import { LIST_SEARCH_MIN } from '../listView'
import { NO_REPOSITORY } from '../routineList'
import type { Task } from '../types/workspace'
import { NO_PROJECT } from '../types/workspace'
import { THREAD_BOARD_GROUPS, THREAD_BOARD_LABELS, type ThreadBoardGroup, type ThreadBoardSection } from './threadBoard'
import type { WorkArtifactFilter, WorkArtifactValues, WorkPullFilter, WorkPullValues } from './workPages'

/**
 * The search and filters of a project's lists (its threads, pull requests and artifacts; `routineList` has those of its
 * routines), the same on the desktop and the phone. An empty value shows everything.
 */
type WorkView = Readonly<Record<string, string>>
type Translate = (text: string) => string

/** One filter as a toolbar draws it, in the reader's language. */
export interface ListChoice {
  key: string
  label: string
  value: string
  /** What it reads while it shows everything comes first, with an empty value. */
  options: { value: string; label: string }[]
  /** Names its search, for a list of values that can grow long. */
  search?: string
}

/** How many of a view's search and filters narrow the list. */
export const narrowing = (view: WorkView) =>
  Object.entries(view).filter(([key, value]) => (key === 'query' ? value.trim() : value)).length

/** A short list needs no tools, unless they are why it is short. */
export const showsListTools = (total: number, view: WorkView) =>
  total >= LIST_SEARCH_MIN || Object.values(view).some(Boolean)

/** A filter over the values the list has; none while it has one, which would change nothing. */
function choice(
  key: string,
  label: string,
  all: string,
  value: string,
  values: readonly string[],
  nameOf: (value: string) => string,
  search?: string,
  least = 2,
): ListChoice[] {
  const offered = value && !values.includes(value) ? [...values, value] : values
  if (offered.length < least && !value) return []
  return [
    {
      key,
      label,
      value,
      options: [{ value: '', label: all }, ...offered.map((entry) => ({ value: entry, label: nameOf(entry) }))],
      ...(search ? { search } : null),
    },
  ]
}

/* --- Threads --- */

export type BoardView = Record<'query' | 'state' | 'repository' | 'host', string>
export const BOARD_VIEW: BoardView = { query: '', state: '', repository: '', host: '' }

/** What the filters read of a thread; `repository` is its project's name, and undefined while that is not known. */
export interface BoardPlace {
  host: string
  repository: string | undefined
}

const repositoryOf = (task: Pick<Task, 'projectId'>, { repository }: BoardPlace) =>
  task.projectId === NO_PROJECT ? NO_REPOSITORY : repository

type BoardThread = Pick<Task, 'title' | 'channel' | 'projectId'>

/** The groups of a project's threads with only those the view shows; groups left empty go. */
export function viewBoard<T>(
  sections: readonly ThreadBoardSection<T>[],
  view: BoardView,
  read: (thread: T) => BoardPlace & { task: BoardThread },
): ThreadBoardSection<T>[] {
  return sections.flatMap(({ group, threads }) => {
    if (view.state && view.state !== group) return []
    const shown = threads.filter((thread) => {
      const place = read(thread)
      return (
        (!view.host || place.host === view.host) &&
        (!view.repository || repositoryOf(place.task, place) === view.repository) &&
        threadMatches(place.task, place.repository, view.query)
      )
    })
    return shown.length ? [{ group, threads: shown }] : []
  })
}

/** What a host pages of the done threads under the view; its projects are named by id there. */
export const boardDoneFilter = (
  view: BoardView,
  projects: readonly { id: string; name: string }[],
): Pick<DoneFilter, 'query' | 'projects'> => ({
  ...(view.query.trim() ? { query: view.query.trim().slice(0, 200) } : null),
  ...(view.repository
    ? {
        projects:
          view.repository === NO_REPOSITORY
            ? [NO_PROJECT]
            : projects.filter(({ name }) => name === view.repository).map(({ id }) => id),
      }
    : null),
})

/** The filters of a project's threads, over all of them, narrowed or not. */
export function boardChoices<T>(
  sections: readonly ThreadBoardSection<T>[],
  view: BoardView,
  read: (thread: T) => BoardPlace & { task: BoardThread },
  hostName: (id: string) => string,
  t: Translate,
): ListChoice[] {
  const threads = sections.flatMap((section) => section.threads).map(read)
  const groups = new Set<ThreadBoardGroup>(sections.map(({ group }) => group))
  const repositories = new Set(
    threads.map((place) => repositoryOf(place.task, place)).filter((name) => name !== undefined),
  )
  const last = (name: string) => +(name === NO_REPOSITORY)
  return [
    ...choice(
      'state',
      t('State'),
      t('All states'),
      view.state,
      THREAD_BOARD_GROUPS.filter((group) => groups.has(group)),
      (group) => t(THREAD_BOARD_LABELS[group as ThreadBoardGroup]),
    ),
    ...choice(
      'repository',
      t('Repository'),
      t('All repositories'),
      view.repository,
      [...repositories].sort((a, b) => last(a) - last(b) || a.localeCompare(b)),
      (name) => (name === NO_REPOSITORY ? t('No repository') : name),
      t('Search repositories'),
    ),
    ...choice('host', t('Hosts'), t('All hosts'), view.host, [...new Set(threads.map(({ host }) => host))], hostName),
  ]
}

/* --- Pull requests --- */

export type WorkPullView = Record<'query' | 'state' | 'checks' | 'repository', string>
export const WORK_PULL_VIEW: WorkPullView = { query: '', state: '', checks: '', repository: '' }

/** What the hosts are asked for: only what narrows the list. */
export const workPullFilter = (view: WorkPullView): WorkPullFilter => {
  const query = view.query.trim().slice(0, 200)
  return Object.fromEntries(Object.entries({ ...view, query }).filter(([, value]) => value))
}

const PULL_STATES: Record<string, string> = { open: 'Open', merged: 'Merged', closed: 'Closed' }
const PULL_CHECKS: Record<string, string> = {
  failure: 'Checks failed',
  pending: 'Checks running',
  success: 'Checks passed',
}

export const workPullChoices = (values: WorkPullValues, view: WorkPullView, t: Translate): ListChoice[] => [
  ...choice('state', t('State'), t('All states'), view.state, values.states, (state) => t(PULL_STATES[state]!)),
  ...choice('checks', t('Checks'), t('Any checks'), view.checks, values.checks, (checks) => t(PULL_CHECKS[checks]!)),
  ...choice(
    'repository',
    t('Repository'),
    t('All repositories'),
    view.repository,
    values.repositories,
    (name) => name,
    t('Search repositories'),
  ),
]

/* --- Artifacts --- */

/** `kind` is an artifact's kind, or `pinned`. */
export type WorkArtifactView = Record<'query' | 'kind', string>
export const WORK_ARTIFACT_VIEW: WorkArtifactView = { query: '', kind: '' }

export const workArtifactFilter = ({ query, kind }: WorkArtifactView): WorkArtifactFilter => ({
  ...(query.trim() ? { query: query.trim().slice(0, 200) } : null),
  ...(kind === 'pinned' ? { pinned: true } : kind ? { kind: kind as ArtifactKind } : null),
})

const ARTIFACT_WORDS: Record<string, string> = { pinned: 'Pinned', page: 'Page', doc: 'Doc' }

/** By kind once there are several, and the pinned ones alone once some are pinned and some are not. */
export function workArtifactChoices(values: WorkArtifactValues, view: WorkArtifactView, t: Translate): ListChoice[] {
  const kinds = ARTIFACT_KINDS.filter((kind) => values.kinds.includes(kind))
  const offered = [...(values.pinned ? ['pinned'] : []), ...(kinds.length > 1 ? kinds : [])]
  if (!offered.length && !view.kind) return []
  // Beside the choice of all, one value already narrows the list here.
  return choice('kind', t('Kind'), t('All kinds'), view.kind, offered, (kind) => t(ARTIFACT_WORDS[kind]!), undefined, 1)
}
