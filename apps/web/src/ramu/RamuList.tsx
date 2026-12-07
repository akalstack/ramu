import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import type { RamuTopic, Task, TopicFolder } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { threadStatus } from '@ramu/shared/chat/threadStatus'
import { BrandIcon } from '@/components/brand-icon'
import { DeviceIcon } from '@/components/device-icon'
import { ChevronDown, Ellipsis, Folder, Layers, MessagesSquare, Plus, Target } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup, ListRow, SectionList } from '../navigation/SectionLayout'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { byAttention, sidebarThreads, threadProjectName } from '../sidebar/projects/threadLists'
import { threadsOfTopic } from '@ramu/shared/workThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { topicUnread } from './channelTopics'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { useRamuChat } from './RamuPage'
import { NewTopicDialog, TopicNameDialog, useTopicCalls, useTopicMenu } from './TopicTabs'
import { selectTopic, useTopicFolders } from './topics'
import { dropFolder, dropTopic } from './topicLayout'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'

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
 * Ramu's list: the main chat pinned on top, the person's own topics under it, New topic, then Channels: the
 * topics chat-app groups talk to, made on their own and named after the group. Each row says how its chat stands in one
 * line, with a red dot while something in it waits on the person and a grey one for news not seen yet.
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
  const kinds = useChannelKinds(host.id, host.status !== 'offline' && topics.some(isChannelTopic))
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    const open = () => setCreating(true)
    window.addEventListener('ramu:new-topic', open)
    return () => window.removeEventListener('ramu:new-topic', open)
  }, [])
  const status = (task: Task | undefined, unread = task ? ws.unread.has(task.id) : false) => {
    if (!task) return undefined
    const state = threadStatus(task, unread)
    return state ? t(state.short) : timeAgo(task.lastActiveAt)
  }
  // A channel topic's answers already reached the chat app, so its line doesn't call them unseen.
  const topicStatus = (entry: RamuTopic) =>
    status(ws.task(entry.taskId), !isChannelTopic(entry) && ws.unread.has(entry.taskId))
  const unread = (entry: RamuTopic) => topicUnread(entry, ws.unread, (taskId) => ws.task(taskId))
  const folders = useTopicFolders(host.id, host.status !== 'offline').data ?? []
  const calls = useTopicCalls()
  const { viewOnly } = useHostWriteAccess()
  const layout = listLayout(topics, folders)
  const byId = new Map(topics.map((entry) => [entry.id, entry]))
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  // A drag ends with a click on the row let go, which must not open that topic.
  const dragged = useRef(false)
  const dragDone = () => setTimeout(() => (dragged.current = false))
  const drop = ({ active, over }: DragEndEvent) => {
    dragDone()
    if (!over || viewOnly) return
    const [kind, id] = splitKey(String(active.id))
    const [overKind, overId] = splitKey(String(over.id))
    const next =
      kind === 'folder'
        ? overKind === 'folder' && dropFolder(layout, id, overId)
        : dropTopic(
            layout,
            id,
            overKind === 'area' ? { kind: 'top' } : { kind: overKind, id: overId },
            (topicId) => !!byId.get(topicId) && isChannelTopic(byId.get(topicId)!),
          )
    if (next) void calls.arrange(next)
  }
  const row = (id: string) => {
    const entry = byId.get(id)!
    const kind = entry.channels.map((binding) => kinds.get(binding.channelId)).find(Boolean)
    return (
      <TopicRow
        key={entry.id}
        topic={entry}
        topics={topics}
        folders={{
          list: folders,
          move: (folderId) => {
            const next = dropTopic(
              layout,
              entry.id,
              folderId ? { kind: 'folder', id: folderId } : { kind: 'top' },
              () => isChannelTopic(entry),
            )
            if (next) void calls.arrange(next)
          },
        }}
        draggable={!viewOnly}
        icon={
          kind ? (
            <BrandIcon brand={kind} size={13} />
          ) : entry.icon ? (
            <span className="text-[13px] leading-none">{entry.icon}</span>
          ) : isChannelTopic(entry) ? (
            <MessagesSquare />
          ) : (
            <Target />
          )
        }
        status={topicStatus(entry)}
        attention={(counts.topics[entry.id] ?? 0) > 0}
        unread={unread(entry)}
        selected={topic?.id === entry.id && !threadOpen}
        onOpen={() => {
          if (!dragged.current) openChat(entry.id)
        }}
      />
    )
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
            className="-ml-2 h-7 border-0 max-w-[calc(100%+0.5rem)] min-w-0 justify-start gap-1.5 rounded-(--radius-s) px-2 text-[length:var(--font-control)] font-medium text-foreground focus-visible:ring-0 aria-expanded:bg-fill-hover"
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
        title={t('Main chat')}
        status={status(mainTask)}
        attention={counts.main > 0}
        selected={!topic && !threadOpen}
        onClick={() => openChat(null)}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={() => (dragged.current = true)}
        onDragCancel={dragDone}
        onDragEnd={drop}
      >
        <DropArea id="top">
          <SortableContext items={layout.top.map(topicKey)} strategy={verticalListSortingStrategy}>
            {layout.top.map(row)}
          </SortableContext>
        </DropArea>
        <ListRow
          icon={<Plus />}
          title={t('New topic')}
          className="text-muted-foreground"
          onClick={() => setCreating(true)}
        />
        <SortableContext
          items={layout.folders.map((entry) => folderKey(entry.id))}
          strategy={verticalListSortingStrategy}
        >
          {layout.folders.map((entry, index) => (
            <FolderGroup
              key={entry.id}
              folder={folders.find((folder) => folder.id === entry.id)!}
              count={entry.topicIds.length}
              place={{ index, of: layout.folders.length }}
              moveTo={(to) => {
                const target = layout.folders[to]
                const next = target && dropFolder(layout, entry.id, target.id)
                if (next) void calls.arrange(next)
              }}
            >
              <SortableContext items={entry.topicIds.map(topicKey)} strategy={verticalListSortingStrategy}>
                {entry.topicIds.map(row)}
              </SortableContext>
            </FolderGroup>
          ))}
        </SortableContext>
        {layout.channels.length > 0 && (
          <ListGroup id="ramu-channel-topics" title={t('Channels')} count={layout.channels.length}>
            <SortableContext items={layout.channels.map(topicKey)} strategy={verticalListSortingStrategy}>
              {layout.channels.map(row)}
            </SortableContext>
          </ListGroup>
        )}
      </DndContext>
      {creating && <NewTopicDialog onClose={() => setCreating(false)} />}
      <ChatThreads topic={topic} topics={topics} />
    </SectionList>
  )
}

/** How many of the chat's threads the shortcut list shows; the rest are in Threads. */
const CHAT_THREAD_LIMIT = 6

/**
 * Shortcuts to the threads the chat on screen looks after: a topic's own threads, or for the main chat the ones no topic
 * holds. Each is the thread list's own row, so opening one moves to Threads with it open, and its one-click answer works
 * here too. A thread belongs to one chat, so its reports go to one place; the main chat still sees them all.
 */
function ChatThreads({ topic, topics }: { topic: RamuTopic | null; topics: RamuTopic[] }) {
  useLanguage()
  const ws = useWorkspace()
  const inTopics = new Set(topics.flatMap((entry) => entry.threadIds))
  const own = topic ? threadsOfTopic(ws.tasks, topic) : ws.tasks.filter((task) => !inTopics.has(task.id))
  // What needs the person leads; threads that only finished come last, behind All in Threads once there are many.
  const threads = byAttention(sidebarThreads(own).active)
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

/** Ids in the drag: `topic:<id>`, `folder:<id>`, and `area:top` for the top level's own space. */
const topicKey = (id: string) => `topic:${id}`
const folderKey = (id: string) => `folder:${id}`
function splitKey(key: string): ['topic' | 'folder' | 'area', string] {
  const at = key.indexOf(':')
  return [key.slice(0, at) as 'topic' | 'folder' | 'area', key.slice(at + 1)]
}

/**
 * The drop under the pointer, the smallest first so a topic inside a folder wins over the folder. A dragged folder
 * lands only on folders.
 */
const collisions: CollisionDetection = (args) => {
  const folder = String(args.active.id).startsWith('folder:')
  const scoped = folder
    ? {
        ...args,
        droppableContainers: args.droppableContainers.filter((entry) => String(entry.id).startsWith('folder:')),
      }
    : args
  const hits = pointerWithin(scoped)
  return hits.length ? hits : closestCenter(scoped)
}

/** The top level's own space, so a topic dragged out of a folder lands there even when no other topic is. */
function DropArea({ id, children }: { id: string; children: ReactNode }) {
  const { setNodeRef } = useDroppable({ id: `area:${id}` })
  return (
    <div ref={setNodeRef} className="flex min-h-1 flex-col gap-0.5">
      {children}
    </div>
  )
}

/** A folder: a collapsible group of topics that is dragged by its row and takes topics dropped on it. */
function FolderGroup({
  folder,
  count,
  place,
  moveTo,
  children,
}: {
  folder: TopicFolder
  count: number
  place: { index: number; of: number }
  moveTo: (index: number) => void
  children: ReactNode
}) {
  useLanguage()
  const calls = useTopicCalls()
  const { viewOnly } = useHostWriteAccess()
  const [dialog, setDialog] = useState<'rename' | null>(null)
  const { setNodeRef, listeners, transform, transition, isDragging, isOver, active } = useSortable({
    id: folderKey(folder.id),
    disabled: viewOnly,
  })
  const items: MenuEntry[] = viewOnly
    ? []
    : [
        { key: 'rename', label: t('Rename…'), onSelect: () => setDialog('rename') },
        ...(place.index > 0 ? [{ key: 'up', label: t('Move up'), onSelect: () => moveTo(place.index - 1) }] : []),
        ...(place.index < place.of - 1
          ? [{ key: 'down', label: t('Move down'), onSelect: () => moveTo(place.index + 1) }]
          : []),
        { key: 'sep', separator: true },
        { key: 'delete', label: t('Delete folder'), onSelect: () => void calls.deleteFolder(folder.id) },
      ]
  const takesTopic = isOver && String(active?.id).startsWith('topic:')
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn('rounded-(--radius-s)', isDragging && 'opacity-60', takesTopic && 'bg-accent/60')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <ListGroup
        id={`ramu-folder-${folder.id}`}
        title={folder.title}
        icon={Folder}
        count={count}
        actions={
          items.length > 0 && (
            <Menu label={t('Folder options')} icon={<Ellipsis size={14} />} align="end" items={items} />
          )
        }
      >
        {children}
      </ListGroup>
      {dialog === 'rename' && (
        <TopicNameDialog
          title={t('Rename folder')}
          confirmLabel={t('Rename')}
          name={folder.title}
          onSave={(title) => calls.renameFolder(folder.id, title)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  )
}

/** A topic's row, with its actions in a menu on hover and on right-click; dragged to reorder or move it. */
function TopicRow({
  topic,
  topics,
  folders,
  draggable,
  icon,
  status,
  attention,
  unread,
  selected,
  onOpen,
}: {
  topic: RamuTopic
  topics: RamuTopic[]
  folders: { list: TopicFolder[]; move: (folderId: string | null) => void }
  draggable: boolean
  icon: React.ReactNode
  status: string | undefined
  attention: boolean
  unread: boolean
  selected: boolean
  onOpen: () => void
}) {
  const { items, dialogs } = useTopicMenu(topic, topics, folders)
  const context = useContextMenu(t('Topic options'), items)
  const { setNodeRef, listeners, transform, transition, isDragging } = useSortable({
    id: topicKey(topic.id),
    disabled: !draggable,
  })
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      className={cn('group/topic relative', isDragging && 'z-10 opacity-60')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <ListRow
        icon={icon}
        title={topic.title}
        status={status}
        attention={attention}
        unread={unread}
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
