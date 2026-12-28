import { threadsOf } from '../chat/threadSummary'
import { AUTO_PROJECT, NO_PROJECT, type Task, type TaskContext } from '../types/workspace'
import { folderName } from './hostFolders'

/** The headings of a repository list inside a project, to be translated. */
export const CONTEXT_GROUP = 'Context'
export const OTHER_REPOSITORIES_GROUP = 'Other repositories'

/** One entry of a project's Context a list offers: a repository Ramu has, or a plain folder. */
export type ContextPlace<P> =
  { kind: 'repository'; repository: P } | { kind: 'folder'; path: string; name: string; id: string }

export interface RepositoryGroups<P> {
  /** What this project works with, the one used last first. */
  context: ContextPlace<P>[]
  /** Every other repository of the host, by name. */
  others: P[]
  /** The repository of the Context its threads worked in last; null while none did. */
  latest: string | null
}

export type PlaceTask = Pick<Task, 'id' | 'status' | 'startedFrom' | 'reportsTo' | 'projectId' | 'lastActiveAt'>

/** The repositories a project's threads work in, the one worked in last first. */
export function repositoriesOfThreads(chatId: string, tasks: readonly PlaceTask[]): string[] {
  const threads = threadsOf(chatId, tasks).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  return [...new Set(threads.map((task) => task.projectId))].filter((id) => id !== NO_PROJECT && id !== AUTO_PROJECT)
}

/**
 * The repositories of a project's host, those of its Context apart, for every list inside a project. A repository one
 * of its threads worked in counts as Context though nobody added it, unless the person took it out. Those used come
 * first, the latest at the top, then the rest in the order they were added. A host without `context` counts by use alone.
 */
export function repositoryGroups<P extends { id: string; name: string }>(
  chatId: string,
  tasks: readonly PlaceTask[],
  repositories: readonly P[],
  context: TaskContext | undefined,
): RepositoryGroups<P> {
  const known = new Map(repositories.filter(({ id }) => id !== NO_PROJECT).map((entry) => [entry.id, entry]))
  const removed = new Set(context?.removed)
  const used = repositoriesOfThreads(chatId, tasks).filter((id) => known.has(id) && !removed.has(id))
  const held = context?.items ?? []
  const added = held.flatMap((item) => (item.kind === 'repository' && known.has(item.id) ? [item.id] : []))
  const inContext = [...new Set([...used, ...added])]
  return {
    context: [
      ...inContext.map((id) => ({ kind: 'repository' as const, repository: known.get(id)! })),
      ...held.flatMap((item) =>
        item.kind === 'folder'
          ? [{ kind: 'folder' as const, path: item.path, name: folderName(item.path), id: item.ctx }]
          : [],
      ),
    ],
    others: [...known.values()]
      .filter(({ id }) => !inContext.includes(id))
      .sort((a, b) => a.name.localeCompare(b.name)),
    latest: used[0] ?? null,
  }
}

/** One line of a project's Context. `used` marks a repository nobody added, which its threads worked in. */
export type ContextEntry<P> = ContextPlace<P> & { used?: true }

/**
 * A project's Context as its details list it: what is in it, in the order it was added, then the repositories its
 * threads used that are not, the latest first. One the person took out stays out, and none is there twice. A host
 * without `context` tells only what the threads used.
 */
export function contextEntries<P extends { id: string; name: string }>(
  chatId: string,
  tasks: readonly PlaceTask[],
  repositories: readonly P[],
  context: TaskContext | undefined,
): ContextEntry<P>[] {
  const known = new Map(repositories.filter(({ id }) => id !== NO_PROJECT).map((entry) => [entry.id, entry]))
  const held = context?.items ?? []
  const inContext = new Set(held.flatMap((item) => (item.kind === 'repository' ? [item.id] : [])))
  const removed = new Set(context?.removed)
  return [
    ...held.flatMap((item): ContextEntry<P>[] => {
      if (item.kind === 'folder')
        return [{ kind: 'folder', path: item.path, name: folderName(item.path), id: item.ctx }]
      const repository = known.get(item.id)
      return repository ? [{ kind: 'repository', repository }] : []
    }),
    ...repositoriesOfThreads(chatId, tasks).flatMap((id): ContextEntry<P>[] => {
      const repository = known.get(id)
      return repository && !inContext.has(id) && !removed.has(id)
        ? [{ kind: 'repository', repository, used: true }]
        : []
    }),
  ]
}

/** What a line of the Context is called. */
export const contextEntryName = (entry: ContextEntry<{ name: string }>) =>
  entry.kind === 'folder' ? entry.name : entry.repository.name

/** The repositories alone, under their headings, for a list that picks one; no heading when there is nothing to tell apart. */
export function repositorySections<P>(groups: RepositoryGroups<P>): { title: string | null; repositories: P[] }[] {
  const context = groups.context.flatMap((place) => (place.kind === 'repository' ? [place.repository] : []))
  if (!context.length) return groups.others.length ? [{ title: null, repositories: groups.others }] : []
  return [
    { title: CONTEXT_GROUP, repositories: context },
    ...(groups.others.length ? [{ title: OTHER_REPOSITORIES_GROUP, repositories: groups.others }] : []),
  ]
}
