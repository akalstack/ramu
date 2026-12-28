import { useMemo, useState } from 'react'
import { contextLine } from '@ramu/shared/chat/chatContext'
import { contextEntries, type ContextEntry } from '@ramu/shared/workspace/repositoryGroups'
import { hostRepositories } from './issueProject'
import { hostThreads } from './projectRepositories'
import { useLatestStore, useStoreValue } from './store'
import { showError } from './toast'
import type { Chat, MobileProject } from './types'

const NO_ENTRIES: ContextEntry<MobileProject>[] = []

/** What a project works with on its host: its Context, then the repositories its threads used, with a way to add those. */
export function useProjectContext(chat: Chat | undefined, viewOnly: boolean | undefined) {
  const latest = useLatestStore()
  const chats = useStoreValue((store) => store.chats)
  const projects = useStoreValue((store) => store.projects)
  const [adding, setAdding] = useState(false)
  const taskId = chat?.taskId
  const computerId = chat?.computerId
  const context = chat?.context
  const entries = useMemo(
    () =>
      taskId && computerId
        ? contextEntries(taskId, hostThreads(chats, computerId), hostRepositories(projects, computerId), context)
        : NO_ENTRIES,
    [taskId, computerId, chats, projects, context],
  )
  const add = async (id: string) => {
    if (!taskId || !computerId) return
    setAdding(true)
    try {
      const { invoke } = latest()
      // Read first: another device may have changed the list.
      const line = contextLine(await invoke(computerId, 'chats.context', taskId), [{ id }])
      await invoke(computerId, 'chats.setContext', taskId, line.with)
    } catch (error) {
      showError(error as string, { again: true })
    } finally {
      setAdding(false)
    }
  }
  return {
    entries,
    /** An older host does not say what its Context holds, so it offers nothing to add. */
    add: viewOnly || !context ? undefined : (id: string) => void add(id),
    adding,
  }
}
