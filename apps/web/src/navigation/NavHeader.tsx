// What a thread's header adds for where it was opened from: the chat it came from, or a link to its home.
import { placeThread } from '@ramu/shared/navigation'
import { isRamuChat, mainChatTitle } from '@ramu/shared/workThreads'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ChevronRight } from '@/icons'
import { t, useLanguage } from '../i18n'
import { selectTopic, useRamuTopics, useSelectedTopic } from '../ramu/topics'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { hereOrigin, NO_ORIGIN, openThread } from './openThread'

/** The header's way back: before the title, "‹chat› ›" for a thread opened from one of Ramu's chats. */
export function ChatBreadcrumb({ task }: { task: Task }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const selected = useSelectedTopic(host.id)
  const topics = useRamuTopics(host.id, host.status !== 'offline').data ?? []
  const header = headerOf(ws, host.id, task)
  if (header.kind !== 'breadcrumb') return null
  // The chat that looks after the thread, as the sidebar lists it under: its topic, else the main chat. Until the topics
  // load, the chat it was opened from.
  const own = topics.find((topic) => topic.threadIds.includes(task.id))
  const topicId = topics.length ? (own?.id ?? null) : selected
  const name = topicId
    ? (own?.title ?? topics.find((topic) => topic.id === topicId)?.title ?? t('Topic'))
    : (mainChatTitle(ws.tasks) ?? t('Main chat'))
  return (
    <nav
      aria-label={t('Breadcrumb')}
      className="flex min-w-0 flex-none items-center gap-1 [-webkit-app-region:no-drag]"
    >
      <Button
        variant="ghost"
        size="xs"
        className="max-w-48 min-w-0 text-muted-foreground hover:text-foreground"
        title={t('Back to {0}', { 0: name })}
        onClick={() => {
          selectTopic(host.id, topicId)
          ws.showSection('ramu', null)
        }}
      >
        <span className="truncate">{name}</span>
      </Button>
      <ChevronRight size={12} aria-hidden className="flex-none text-muted-foreground" />
    </nav>
  )
}

/** After the title, for a thread opened from Needs you: a quiet link to where it lives, its thread list or its chat. */
export function ShowInLink({ task }: { task: Task }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const header = headerOf(ws, host.id, task)
  if (header.kind !== 'show-in') return null
  return (
    <Button
      variant="ghost"
      size="xs"
      className="flex-none text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
      onClick={() => openThread(ws, host.id, task.id, NO_ORIGIN)}
    >
      {header.home === 'chat' ? t('Show in chat') : t('Show in Threads')}
    </Button>
  )
}

const headerOf = (ws: ReturnType<typeof useWorkspace>, host: string, task: Task) => {
  const placement = placeThread({
    thread: { taskId: task.id, ...(isRamuChat(task) ? { conversation: { topicId: task.topic?.id ?? null } } : {}) },
    origin: hereOrigin(ws, host),
  })
  return placement.center === 'thread' ? placement.header : { kind: 'thread' as const }
}
