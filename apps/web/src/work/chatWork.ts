import { chatsSection } from '@ramu/shared/chat/conversations'
import type { PlacedThread } from '@ramu/shared/chat/threadBoard'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import type { Task } from '@ramu/shared/types'

/** Every host's threads by the chat they belong to. */
export interface ChatWork {
  /** The threads of one chat, those it started on linked hosts included. */
  of(host: string, chatId: string): readonly PlacedThread<Task>[]
  /** The chat a thread belongs to; null for a chat and for a thread the person started. */
  chatOf(host: string, taskId: string): PlacedThread<Task> | null
}

export type HostTasks = readonly [host: string, tasks: readonly Task[]]

const keyOf = (host: string, taskId: string) => `${host}:${taskId}`

export function chatWork(hosts: readonly HostTasks[]): ChatWork {
  const placed = new Map<string, { host: string; task: Task; id: string }>()
  const rows = hosts.flatMap(([host, tasks]) =>
    // Two hosts may hold a thread of the same id, such as one moved between them.
    tasks.filter((task) => !isArchivedThread(task)).map((task) => ({ ...task, id: keyOf(host, task.id), host, task })),
  )
  for (const row of rows) placed.set(row.id, row)
  const threads = new Map<string, PlacedThread<Task>[]>()
  const chats = new Map<string, PlacedThread<Task>>()
  for (const group of chatsSection(
    rows,
    (row) => row.host,
    (row) => row.task.id,
  ).groups)
    for (const chat of group.tasks) {
      const work = group.work[chat.id] ?? []
      threads.set(
        chat.id,
        work.map((row) => ({ host: row.host, task: row.task })),
      )
      for (const row of work) chats.set(row.id, { host: chat.host, task: chat.task })
    }
  return {
    of: (host, chatId) => threads.get(keyOf(host, chatId)) ?? [],
    chatOf: (host, taskId) => chats.get(keyOf(host, taskId)) ?? null,
  }
}
