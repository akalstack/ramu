import { repositoryGroups, type RepositoryGroups } from '@ramu/shared/workspace/repositoryGroups'
import type { useStore } from './store'
import { hostRepositories } from './issueProject'
import type { MobileProject } from './types'

/** The repositories of a project's host, those of its Context apart, by their ids on that host, as on the desktop. */
export function projectRepositories(
  store: Pick<ReturnType<typeof useStore>, 'chats' | 'projects'>,
  computerId: string,
  chatId: string,
): RepositoryGroups<MobileProject> {
  const threads = store.chats.filter((chat) => chat.computerId === computerId)
  return repositoryGroups(
    chatId,
    threads.map(({ taskId, status, startedFrom, reportsTo, projectId, lastActiveAt }) => ({
      id: taskId,
      status,
      startedFrom,
      reportsTo,
      projectId: projectId.slice(projectId.indexOf(':') + 1),
      lastActiveAt,
    })),
    hostRepositories(store.projects, computerId),
    threads.find((chat) => chat.taskId === chatId)?.context,
  )
}
