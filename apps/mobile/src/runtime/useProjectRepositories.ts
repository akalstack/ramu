import { useMemo } from 'react'
import { projectRepositories } from '@ramu/shared/workspace/projectPlace'
import { useStoreValue } from './store'
import type { Chat } from './types'

const rawId = (id: string) => id.slice(id.indexOf(':') + 1)

/** The repositories a project's threads have used on its host, the one worked in last first. */
export function useProjectRepositories(chat: Chat | undefined): { id: string; name: string }[] {
  const chats = useStoreValue((store) => store.chats)
  const projects = useStoreValue((store) => store.projects)
  const taskId = chat?.taskId
  const computerId = chat?.computerId
  return useMemo(
    () =>
      taskId
        ? projectRepositories(
            taskId,
            chats
              .filter((other) => other.computerId === computerId)
              .map((other) => ({ ...other, id: other.taskId, projectId: rawId(other.projectId) })),
            projects
              .filter((project) => project.computerId === computerId)
              .map((project) => ({ id: rawId(project.id), name: project.name })),
          )
        : [],
    [taskId, computerId, chats, projects],
  )
}
