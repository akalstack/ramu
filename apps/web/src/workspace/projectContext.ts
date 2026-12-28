import { useMemo, useState } from 'react'
import { contextLine } from '@ramu/shared/chat/chatContext'
import type { Project, Task } from '@ramu/shared/types'
import { contextEntries, type ContextEntry } from '@ramu/shared/workspace/repositoryGroups'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { errorText } from '../lib/errors'
import { useHost } from './HostProvider'
import { openFiles } from './panelOpen'
import { setSavedPanelTarget } from './panelTarget'
import { useWorkspace } from './workspace'

const NO_ENTRIES: ContextEntry<Project>[] = []

/** What a project works with: its Context, then the repositories its threads used, with what a press on one does. */
export function useProjectContext(task: Task | null | undefined) {
  const ws = useWorkspace()
  const { id: host, invoke } = useHost()
  const viewOnly = useViewOnly()
  const [adding, setAdding] = useState<string | null>(null)
  const entries = useMemo(
    () => (task ? contextEntries(task.id, ws.tasks, ws.projects, task.context) : NO_ENTRIES),
    [task, ws.tasks, ws.projects],
  )
  const open = (entry: ContextEntry<Project>) => {
    if (!task) return
    if (entry.kind === 'repository') return ws.openProject(entry.repository.id)
    setSavedPanelTarget(host, task.id, entry.id)
    openFiles(ws, task.id)
  }
  const add = async ({ id }: { id: string }) => {
    if (!task) return
    setAdding(id)
    try {
      // Read first: another device may have changed the list.
      const line = contextLine(await invoke('chats.context', task.id), [{ id }])
      await invoke('chats.setContext', task.id, line.with)
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setAdding(null)
    }
  }
  return {
    entries,
    /** Undefined for a viewer, whom the host refuses a folder's files. */
    open: (entry: ContextEntry<Project>) => (viewOnly && entry.kind === 'folder' ? undefined : () => open(entry)),
    /** An older host does not say what its Context holds, so it offers nothing to add. */
    add: viewOnly || !task?.context ? undefined : (repository: { id: string }) => void add(repository),
    adding,
  }
}
