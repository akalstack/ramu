import { isConversation } from '@ramu/shared/chat/conversations'
import type { WorkScope } from '@ramu/shared/chat/workPages'
import type { Task } from '@ramu/shared/types'
import { ipcQueryKeyOn, queryClient } from '../../dataQueries'
import { queryInvokerFor } from '../../git/hostQuery'
import { workspaceOfTask } from '../../workspace/workspaceModel'

/** What one card reads is asked for again only once it is this old, so moving along the list asks once per row. */
const FRESH_MS = 3_000

/** Where a thread works: its repositories, with the branch each is on. */
export const placesQuery = (host: string, task: Task) => {
  const context = workspaceOfTask(task)
  return {
    queryKey: ipcQueryKeyOn(host, 'tasks.bindings', context),
    staleTime: FRESH_MS,
    queryFn: () => queryInvokerFor(host)('tasks.bindings', context),
  }
}

/** The repositories and folders a project was given. */
export const contextQuery = (host: string, taskId: string) => ({
  queryKey: ipcQueryKeyOn(host, 'chats.context', taskId),
  staleTime: FRESH_MS,
  queryFn: () => queryInvokerFor(host)('chats.context', taskId),
})

/** How many of a project's threads on a host are marked done, those this window does not hold included. */
export const doneCountQuery = (host: string, scope: WorkScope) => ({
  queryKey: ipcQueryKeyOn(host, 'tasks.donePage', 'count', scope),
  staleTime: FRESH_MS,
  queryFn: async () =>
    (await queryInvokerFor(host)('tasks.donePage', null, 0, { list: 'chat' as const, ...scope })).remaining,
})

/** Asks for what a row's card will show while the pointer rests on the row, so the card opens whole. */
export function readCardAhead(host: string, task: Task, viewOnly: boolean) {
  if (!isConversation(task)) return void queryClient.prefetchQuery(placesQuery(host, task))
  void queryClient.prefetchQuery(doneCountQuery(host, { chat: task.id }))
  // A viewer is refused a project's context by the host.
  if (task.contextItems && !viewOnly) void queryClient.prefetchQuery(contextQuery(host, task.id))
}
