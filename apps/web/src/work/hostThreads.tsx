import { useEffect, useRef, type ComponentProps } from 'react'
import type { Computer, Task } from '@ramu/shared/types'
import { rememberHostRows, useHostOverviews } from '../workspace/hostOverview'
import { HostScope, useWorkspacesOf } from '../workspace/workspace'
import { hostRows } from '../sidebar/hostRows'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { sidebarThreads, threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'

/** Every host's threads and projects: from its store once loaded, else from its last known overview. */
export function useHostThreads(computers: readonly Pick<Computer, 'id'>[]) {
  const ids = computers.map((computer) => computer.id)
  const stores = useWorkspacesOf(ids)
  const overviews = useHostOverviews(ids, (id) => !!stores[ids.indexOf(id)])
  // A loaded host's rows are kept as its last known overview, so its threads still list once it disconnects.
  const remembered = useRef(new Map<string, unknown[]>())
  useEffect(() => {
    stores.forEach((store, index) => {
      const id = ids[index]
      if (!store || !id) return
      const last = remembered.current.get(id)
      if (last?.[0] === store.tasks && last[1] === store.projects) return
      remembered.current.set(id, [store.tasks, store.projects])
      rememberHostRows(id, { tasks: store.tasks, projects: store.projects })
    })
  })
  return computers.map((computer, index) => {
    const source = hostRows({ store: stores[index] ?? null, overview: overviews[index] })
    return {
      host: computer.id,
      store: stores[index] ?? null,
      projects: source.projects,
      tasks: source.tasks,
      ...sidebarThreads(source.tasks),
    }
  })
}

export type HostThreads = ReturnType<typeof useHostThreads>[number]

/** A thread from any host, acting through that host. */
export function MergedRow({
  task,
  source,
  hideProjectIcon = false,
  ...row
}: {
  task: Task
  source: HostThreads
  /** The list is of one project, so its icon on every row would repeat. */
  hideProjectIcon?: boolean
} & Pick<
  ComponentProps<typeof TaskRow>,
  'depth' | 'hideAgents' | 'subthreads' | 'onOpen' | 'hidePin' | 'earlierRuns' | 'wide'
>) {
  return (
    <HostScope host={source.host} store={source.store}>
      <TaskRow
        task={task}
        projectName={threadProjectName(source.projects, task.projectId)}
        projectIcon={hideProjectIcon ? undefined : threadProjectIcon(source.projects, task.projectId)}
        {...row}
      />
    </HostScope>
  )
}
