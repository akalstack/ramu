import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import type { OutboxItem } from './store'
import { STANDALONE, type Chat } from './types'

/** The draft that keeps which thread each start on this phone became, so its page finds it after the app was closed. */
export const STARTED_THREADS_KEY = 'started-threads'
const KEPT = 100
const PREFIX = 'pending-'

/** The id a thread or project has from the moment its first message is sent. The host never hears of it. */
export const startedId = (computerId: string, name: string) => `${computerId}:${PREFIX}${name}`
/** Whether this phone made the id up, so asking a host for it finds nothing and says nothing. */
export const isStartedId = (id: string) => id.slice(id.indexOf(':') + 1).startsWith(PREFIX)

function readStarted(saved: string | undefined): [string, string][] {
  try {
    const list: unknown = JSON.parse(saved ?? '[]')
    return Array.isArray(list)
      ? list.filter(
          (entry): entry is [string, string] => Array.isArray(entry) && entry.every((id) => typeof id === 'string'),
        )
      : []
  } catch {
    return []
  }
}

/** The saved record with one more start in it; the oldest leave first. */
export const withStarted = (saved: string | undefined, id: string, taskId: string): string => {
  const kept = readStarted(saved).filter(([started]) => started !== id)
  return JSON.stringify([...kept, [id, taskId]].slice(-KEPT))
}

/** The host's own id of the thread an id on this phone stands for; none for a start that never reached its host. */
export function hostThreadId(drafts: Readonly<Record<string, string>>, id: string): string | undefined {
  if (!isStartedId(id)) return id.slice(id.indexOf(':') + 1) || undefined
  return readStarted(drafts[STARTED_THREADS_KEY]).findLast(([started]) => started === id)?.[1]
}

/**
 * The thread an id leads to. One started here keeps the id its page opened with, while links, notifications and other
 * lists name it by its host's id, and one read again later has only that: either finds it.
 */
export function threadAt(
  { chats, drafts }: { chats: readonly Chat[]; drafts: Readonly<Record<string, string>> },
  id: string | undefined,
): Chat | undefined {
  if (!id) return undefined
  const held = chats.find((chat) => chat.id === id)
  if (held) return held
  const taskId = hostThreadId(drafts, id)
  const computerId = id.slice(0, Math.max(0, id.indexOf(':')))
  return taskId ? chats.find((chat) => chat.taskId === taskId && chat.computerId === computerId) : undefined
}

type Start = Pick<
  OutboxItem,
  'chatId' | 'computerId' | 'projectId' | 'checkout' | 'workspaceId' | 'project' | 'createdAt'
> & {
  settings: NonNullable<OutboxItem['settings']>
}

/** The row a thread or project has here until its host gives its own. */
export const startingChat = (item: Start, title: string): Chat => ({
  id: item.chatId,
  taskId: '',
  sessionId: null,
  computerId: item.computerId,
  projectId: item.projectId ?? STANDALONE,
  title,
  mode: item.checkout ?? 'current',
  workspaceId: item.workspaceId ?? null,
  status: 'idle',
  createdAt: item.createdAt,
  pinnedAt: null,
  lastActiveAt: item.createdAt,
  provider: item.settings.provider,
  model: item.settings.model,
  effort: item.settings.effort ?? '',
  settings: item.settings,
  preview: 'Waiting to send',
  items: [],
  queue: [],
  goal: null,
  branch: '',
  pending: true,
  ...(item.project ? { channel: { id: IN_APP_CHAT_ID, name: '', inApp: true as const } } : {}),
})

/**
 * The saved threads with what the app was closed on: a start whose row was not saved yet has it again, so its message
 * still goes out, and one that had reached its host knows the thread it became.
 */
export function restoreStarted(
  chats: readonly Chat[],
  outbox: readonly OutboxItem[],
  drafts: Readonly<Record<string, string>>,
  title: (item: OutboxItem) => string,
): Chat[] {
  const became = (id: string) => {
    const item = outbox.find((entry) => entry.kind === 'chat' && entry.chatId === id && entry.state === 'accepted')
    return hostThreadId(drafts, id) ?? item?.project?.taskId
  }
  const lost = outbox.filter(
    (item): item is OutboxItem & Start =>
      item.kind === 'chat' &&
      item.state !== 'accepted' &&
      !!item.settings &&
      !chats.some((chat) => chat.id === item.chatId),
  )
  return [
    ...lost.map((item) => startingChat(item, title(item))),
    ...chats.map((chat) => {
      const taskId = chat.pending && !chat.taskId ? became(chat.id) : undefined
      return taskId ? { ...chat, taskId, pending: false } : chat
    }),
  ]
}
