import type { TaskContext } from '../types/workspace'
import { NO_PROJECT } from '../types/workspace'
import { folderName } from './hostFolders'
import { repositoriesOfThreads } from './terminalPlaces'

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
}

type Tasks = Parameters<typeof repositoriesOfThreads>[1]

/**
 * The repositories of a project's host, those of its Context apart, for every list inside a project. A repository one
 * of its threads worked in counts as Context though nobody added it, unless the person took it out. Those used come
 * first, the latest at the top, then the rest in the order they were added. A host without `context` counts by use alone.
 */
export function repositoryGroups<P extends { id: string; name: string }>(
  chatId: string,
  tasks: Tasks,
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
  }
}

/** The heading of each repository in a list, by its id; none without a Context, when a heading would tell nothing. */
export function repositoryHeadings<P extends { id: string }>(groups: RepositoryGroups<P>): Map<string, string> {
  if (!groups.context.length) return new Map()
  return new Map([
    ...groups.context.flatMap((place): [string, string][] =>
      place.kind === 'repository' ? [[place.repository.id, CONTEXT_GROUP]] : [],
    ),
    ...groups.others.map(({ id }): [string, string] => [id, OTHER_REPOSITORIES_GROUP]),
  ])
}
