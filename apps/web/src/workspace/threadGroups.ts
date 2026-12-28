import { useMemo } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { threadBoard, type PlacedThread } from '@ramu/shared/chat/threadBoard'
import { threadsOf } from '@ramu/shared/chat/threadSummary'
import { boardDoneFilter, viewBoard, type BoardView } from '@ramu/shared/chat/workViews'
import type { Project, Task } from '@ramu/shared/types'
import { useDoneList } from '../work/doneList'
import { useChatWork } from '../work/useChatWork'
import { useHost } from './HostProvider'
import { useWorkHosts } from './useWorkContents'
import { useWorkspace, useWorkspacesOf } from './workspace'

const NO_PROJECTS: Project[] = []
const NO_HOSTS: string[] = []

/** The threads a project leads on every host, or a thread on its own, from what this window already holds. */
export function useLedThreads(taskId: string): readonly PlacedThread<Task>[] {
  const { id: host } = useHost()
  const ws = useWorkspace()
  const work = useChatWork()
  const task = ws.task(taskId)
  const project = !!task && isConversation(task)
  const own = useMemo(
    () => (project ? null : threadsOf(taskId, ws.tasks).map((led) => ({ host, task: led }))),
    [host, project, taskId, ws.tasks],
  )
  return own ?? work.of(host, taskId)
}

/** A chat's threads as `view` narrows them, with its done ones read a step at a time while `reads` or a search asks. */
export function useThreadGroups(host: string, chatId: string, view: BoardView, reads: boolean) {
  const threads = useLedThreads(chatId)
  const sections = useMemo(() => {
    const hostOf = new Map(threads.map((thread) => [thread.task, thread.host]))
    return threadBoard(threads.map((thread) => thread.task)).map(({ group, threads: tasks }) => ({
      group,
      threads: tasks.map((task) => ({ host: hostOf.get(task)!, task })),
    }))
  }, [threads])
  const places = useWorkHosts(chatId, threads)
  const every = places.map(({ id }) => id)
  const stores = useWorkspacesOf(every)
  const projectsOf = (on: string) => stores[every.indexOf(on)]?.projects ?? NO_PROJECTS
  const read = ({ host: on, task }: PlacedThread<Task>) => ({
    host: on,
    task,
    repository: projectsOf(on).find((project) => project.id === task.projectId)?.name,
  })
  const shown = viewBoard(sections, view, read)
  // A search or a state looks for threads, so the done ones it finds show without another press.
  const seeksDone = !!view.query.trim() || view.state === 'done'
  const scopes = places.filter(({ id }) => !view.host || id === view.host)
  const hosts = view.state && view.state !== 'done' ? NO_HOSTS : scopes.map(({ id }) => id)
  const done = useDoneList({
    key: JSON.stringify([host, chatId, view]),
    hosts,
    stores: hosts.map((id) => stores[every.indexOf(id)] ?? null),
    threads: shown.find(({ group }) => group === 'done')?.threads ?? [],
    choice: seeksDone || reads,
    typing: !!view.query.trim(),
    filterOf: (on) => ({
      list: 'chat',
      ...scopes.find(({ id }) => id === on)?.scope,
      ...boardDoneFilter(view, projectsOf(on)),
    }),
  })
  const open = shown.flatMap(({ group, threads: placed }) => (group === 'done' ? [] : placed))
  return { sections, shown, open, done, seeksDone, read }
}

export const threadKey = (thread: PlacedThread<Task>) => `${thread.host}:${thread.task.id}`
