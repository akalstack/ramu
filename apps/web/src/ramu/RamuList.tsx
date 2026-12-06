import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { RamuTopic, Task } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { BrandIcon } from '@/components/brand-icon'
import { DeviceIcon } from '@/components/device-icon'
import { ChevronDown, Ellipsis, Layers, Plus, Target } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, timeAgo, useContextMenu } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup, ListRow, SectionList } from '../navigation/SectionLayout'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { sidebarThreads, threadProjectName } from '../sidebar/projects/threadLists'
import { pinnedFirst } from '../sidebar/projects/constants'
import { threadsOfTopic } from '@ramu/shared/workThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { useRamuChat } from './RamuPage'
import { NewTopicDialog, useTopicMenu } from './TopicTabs'
import { selectTopic } from './topics'

/** Each linked channel's app on this host, so a topic a chat-app group talks to shows that app's mark. */
function useChannelKinds(hostId: string, enabled: boolean): Map<string, ChannelKind> {
  const channels = useQuery({
    queryKey: ipcQueryKeyOn(hostId, 'channels.list'),
    queryFn: () => queryInvokerFor(hostId)('channels.list'),
    enabled,
    staleTime: 5 * 60_000,
  })
  return new Map((channels.data?.channels ?? []).map((channel) => [channel.id, channel.kind]))
}

/**
 * Ramu's list: Everything (the main chat) pinned on top, the topics of this host's Ramu chat under it, and New topic.
 * Each row says how its chat stands in one line and has a dot while something in it waits on the person.
 */
export function RamuList({ topics, topic }: { topics: RamuTopic[]; topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  // A thread opened from the list below (or from a chat) shows in the center; choosing a chat puts the chat back.
  const threadOpen = !!ws.ui.activeTaskId
  const openChat = (topicId: string | null) => {
    selectTopic(host.id, topicId)
    if (threadOpen) ws.showSection('ramu', null)
  }
  const { select } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const reachable = computers.filter((computer) => computer.status === 'connected')
  const name = computers.find((computer) => computer.id === host.id)?.name
  const { model } = useNeedsYouModel({ everyHost: true })
  const counts = topicNeedsYou(model, host.id)
  const main = useRamuChat(host.status !== 'offline')
  const kinds = useChannelKinds(host.id, host.status !== 'offline' && topics.some((entry) => entry.channels.length))
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const open = () => setCreating(true)
    window.addEventListener('ramu:new-topic', open)
    return () => window.removeEventListener('ramu:new-topic', open)
  }, [])
  const status = (task: Task | undefined) => {
    if (!task) return undefined
    const state = threadStatus(task, ws.unread.has(task.id))
    return state ? t(state.short) : timeAgo(task.lastActiveAt)
  }
  const mainTask = main.data?.taskId ? ws.task(main.data.taskId) : undefined
  return (
    // The rail already says this is Ramu, so the list has no heading; with several hosts it opens on the host picker.
    <SectionList
      label="Ramu"
      title={
        reachable.length > 1 ? (
          <Menu
            standard
            label={t('Choose host')}
            items={reachable.map((computer) => ({
              key: computer.id,
              selected: computer.id === host.id,
              label: (
                <span className="inline-flex items-center gap-2">
                  <DeviceIcon name={computer.name} size={14} />
                  {computer.name}
                </span>
              ),
              onSelect: () => select(computer.id, { kind: 'ramu' }),
            }))}
            className="-ml-2 flex min-h-7 max-w-full items-center gap-1.5 rounded-(--radius-s) px-2 text-control font-medium text-foreground hover:bg-hover"
            icon={
              <>
                <span className="truncate">{name}</span>
                <ChevronDown size={12} aria-hidden />
              </>
            }
          />
        ) : undefined
      }
    >
      <ListRow
        icon={<Layers />}
        title={t('Everything')}
        status={status(mainTask)}
        attention={counts.main > 0}
        selected={!topic && !threadOpen}
        onClick={() => openChat(null)}
      />
      {topics.map((entry) => {
        const kind = entry.channels.map((binding) => kinds.get(binding.channelId)).find(Boolean)
        return (
          <TopicRow
            key={entry.id}
            topic={entry}
            topics={topics}
            icon={
              kind ? (
                <BrandIcon brand={kind} size={13} />
              ) : entry.icon ? (
                <span className="text-[13px] leading-none">{entry.icon}</span>
              ) : (
                <Target />
              )
            }
            status={status(ws.task(entry.taskId))}
            attention={(counts.topics[entry.id] ?? 0) > 0}
            selected={topic?.id === entry.id && !threadOpen}
            onOpen={() => openChat(entry.id)}
          />
        )
      })}
      <ListRow
        icon={<Plus />}
        title={t('New topic')}
        className="text-muted-foreground"
        onClick={() => setCreating(true)}
      />
      {creating && <NewTopicDialog onClose={() => setCreating(false)} />}
      <ChatThreads topic={topic} topics={topics} />
    </SectionList>
  )
}

/** How many of the chat's threads the shortcut list shows; the rest are in Threads. */
const CHAT_THREAD_LIMIT = 6

/**
 * Shortcuts to the threads the chat on screen looks after: a topic's own threads, or for Everything the ones no topic
 * holds. Each is the thread list's own row, so opening one moves to Threads with it open, and its one-click answer works
 * here too. A thread belongs to one chat, so its reports go to one place; Everything still sees them all.
 */
function ChatThreads({ topic, topics }: { topic: RamuTopic | null; topics: RamuTopic[] }) {
  useLanguage()
  const ws = useWorkspace()
  const inTopics = new Set(topics.flatMap((entry) => entry.threadIds))
  const own = topic ? threadsOfTopic(ws.tasks, topic) : ws.tasks.filter((task) => !inTopics.has(task.id))
  const threads = sidebarThreads(own).active.sort((a, b) => pinnedFirst(a, b) || b.lastActiveAt - a.lastActiveAt)
  if (!threads.length) return null
  const shown = threads.slice(0, CHAT_THREAD_LIMIT)
  return (
    <ListGroup
      id="ramu-chat-threads"
      title={topic ? t('Threads in this topic') : t('Threads it looks after')}
      count={threads.length}
    >
      {shown.map((task) => (
        <TaskRow key={task.id} task={task} projectName={threadProjectName(ws.projects, task.projectId)} />
      ))}
      {threads.length > shown.length && (
        <ListRow
          title={t('All {0} in Threads', { 0: threads.length })}
          className="text-muted-foreground"
          // The Threads list follows the chat chosen here, so it opens on exactly these threads.
          onClick={() => ws.showSection('projects')}
        />
      )}
    </ListGroup>
  )
}

/** A topic's row, with its actions in a menu on hover and on right-click. */
function TopicRow({
  topic,
  topics,
  icon,
  status,
  attention,
  selected,
  onOpen,
}: {
  topic: RamuTopic
  topics: RamuTopic[]
  icon: React.ReactNode
  status: string | undefined
  attention: boolean
  selected: boolean
  onOpen: () => void
}) {
  const { items, dialogs } = useTopicMenu(topic, topics)
  const context = useContextMenu(t('Topic options'), items)
  return (
    <div className="group/topic relative">
      <ListRow
        icon={icon}
        title={topic.title}
        status={status}
        attention={attention}
        selected={selected}
        className={items.length ? 'pr-8' : undefined}
        onClick={onOpen}
        onContextMenu={items.length ? context.onContextMenu : undefined}
        onKeyDown={items.length ? context.onKeyDown : undefined}
      />
      {items.length > 0 && (
        <span className="absolute top-1/2 right-1 hidden -translate-y-1/2 group-hover/topic:flex group-focus-within/topic:flex has-[[aria-expanded=true]]:flex">
          <Menu label={t('Topic options')} icon={<Ellipsis size={14} />} align="end" items={items} />
        </span>
      )}
      {context.menu}
      {dialogs}
    </div>
  )
}
