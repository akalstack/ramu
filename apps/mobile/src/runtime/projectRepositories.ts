import { repositoryGroups, type PlaceTask, type RepositoryGroups } from '@ramu/shared/workspace/repositoryGroups'
import type { useStore } from './store'
import { hostRepositories } from './issueProject'
import type { Chat, MobileProject } from './types'

/** The threads of one host as the shared lists of repositories read them. */
export const hostThreads = (chats: readonly Chat[], computerId: string): PlaceTask[] =>
  chats
    .filter((chat) => chat.computerId === computerId)
    .map(({ taskId, status, startedFrom, reportsTo, projectId, lastActiveAt }) => ({
      id: taskId,
      status,
      startedFrom,
      reportsTo,
      projectId: projectId.slice(projectId.indexOf(':') + 1),
      lastActiveAt,
    }))

/** The repositories of a project's host, those of its Context apart, by their ids on that host, as on the desktop. */
export function projectRepositories(
  store: Pick<ReturnType<typeof useStore>, 'chats' | 'projects'>,
  computerId: string,
  chatId: string,
): RepositoryGroups<MobileProject> {
  return repositoryGroups(
    chatId,
    hostThreads(store.chats, computerId),
    hostRepositories(store.projects, computerId),
    store.chats.find((chat) => chat.computerId === computerId && chat.taskId === chatId)?.context,
  )
}
