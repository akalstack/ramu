import { useEffect, useRef, useState, type ReactNode } from 'react'
import { StatusGlyph } from '@/components/status-glyph'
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
  useDndContext,
} from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import type { Computer, RamuTopic, Task, TopicFolder } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { chatRowStatus, statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { originOfSection } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { ChevronRight, Ellipsis, Folder, Hash, MessagesSquare, Monitor, Plus } from '@/icons'
import { TopicIcon } from './TopicSettings'
import { t, useLanguage } from '../i18n'
import { Menu, timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup } from '../navigation/SectionLayout'
import { Row } from '@/components/list-row'
import { openThread } from '../navigation/openThread'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { chatThreadGroups, chatThreadLine } from '@ramu/shared/chat/chatThreads'
import { isRamuChat, threadsOfTopic } from '@ramu/shared/workThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { topicUnread } from './channelTopics'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ownHostId } from '../hosts'
import { TopicNameDialog, useTopicCalls, useTopicMenu } from './TopicTabs'
import { selectTopic, useRamuTopics, useTopicFolders } from './topics'
import { openTopicDraft } from './topicDraft'
import { ramuHosts } from './hostGroups'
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
 * The sidebar's chats and the threads Ramu looks after: every paired host in a fixed order (this host first), each as
 * a row for its main chat with its topics indented under it, so nothing waits behind a switch. The host on screen also
 * shows its folders and Channels. The threads listed under them are the chat on screen's. Each host's topics live on
 * that host and its chat agent works on its files.
 */
export function RamuList({ topics, topic }: { topics: RamuTopic[]; topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const own = ownHostId()
  const hosts = ramuHosts(useComputers()?.computers ?? [], own)
  const { model } = useNeedsYouModel({ everyHost: true })
  const at = Math.max(
    0,
    hosts.findIndex((entry) => entry.id === host.id),
  )
  const other = (entry: Computer) => (
    <OtherHostChats key={entry.id} host={entry} counts={topicNeedsYou(model, entry.id)} />
  )
  return (
    <div className="flex flex-col gap-0.5" aria-label={t('Chats')} role="group">
      <HostChats
        topics={topics}
        topic={topic}
        counts={topicNeedsYou(model, host.id)}
        hostName={hosts[at]?.id === host.id ? hosts[at].name : t('This host')}
        before={hosts.slice(0, at).map(other)}
        after={hosts.slice(at + 1).map(other)}
      />
      <ChatThreads topic={topic} topics={topics} />
    </div>
  )
}

type HostCounts = ReturnType<typeof topicNeedsYou>

/**
 * A host's main chat: a computer and the host's name (Ramu's own mark stays on the rail), heading the topics indented under it. What waits on the person
 * there shows at its end, and an offline host says so.
 */
function HostRow({
  name,
  online,
  waiting,
  selected,
  onOpen,
  onNewTopic,
}: {
  name: string
  online: boolean
  waiting: boolean
  selected?: boolean
  onOpen: () => void
  /** Opens a new topic's draft on this host; the + shows on hover, in place of the row's end. */
  onNewTopic?: () => void
}) {
  useLanguage()
  const label = t('New topic on {0}', { 0: name })
  return (
    <div className="group/host relative">
      <Row
        height="nav"
        lead={<Monitor size={15} strokeWidth={1.6} />}
        title={name}
        tooltip={t('Ramu on {0}', { 0: name })}
        meta={waiting ? <StatusGlyph status="needs-you" size={12} /> : online ? undefined : t('Offline')}
        selected={selected}
        className={cn(
          'font-medium hover:bg-(--row-hover)',
          !online && '[&_.row-title]:text-muted-foreground',
          onNewTopic && 'group-hover/host:[&_.row-meta]:invisible group-focus-within/host:[&_.row-meta]:invisible',
        )}
        onClick={onOpen}
      />
      {onNewTopic && (
        <span className="absolute top-1/2 right-1 hidden -translate-y-1/2 group-hover/host:flex group-focus-within/host:flex">
          <Button
            variant="ghost"
            size="icon-xs"
            className={ICON_BUTTON_CLASS}
            aria-label={label}
            title={label}
            onClick={onNewTopic}
          >
            <Plus size={14} />
          </Button>
        </span>
      )}
    </div>
  )
}

/** The indent of a host's topics under its row. */
const HOST_TOPICS_CLASS = 'flex flex-col gap-0.5 pl-4'

/**
 * Another host's chats: its main chat's row with its topics indented under it. Choosing one brings that host's chat on
 * screen, and its folders and Channels with it.
 */
function OtherHostChats({ host, counts }: { host: Computer; counts: HostCounts }) {
  useLanguage()
  const { select } = useHostSelection()
  const topics = useRamuTopics(host.id, host.status !== 'offline').data ?? []
  const open = (topicId: string | null) => {
    selectTopic(host.id, topicId)
    select(host.id, { kind: 'ramu' })
  }
  return (
    <>
      <HostRow
        name={host.name}
        online={host.status === 'connected'}
        waiting={counts.main > 0}
        onOpen={() => open(null)}
        onNewTopic={
          host.status === 'connected'
            ? () => {
                openTopicDraft(host.id)
                select(host.id, { kind: 'ramu' })
              }
            : undefined
        }
      />
      <div className={cn(HOST_TOPICS_CLASS, 'empty:hidden')}>
        {topics
          .filter((entry) => !isChannelTopic(entry))
          .map((entry) => (
            <Row
              key={entry.id}
              height="nav"
              lead={
                <TopicIcon goal={false}>
                  {entry.icon ? <span className="text-[13px] leading-none">{entry.icon}</span> : <Hash />}
                </TopicIcon>
              }
              title={entry.title}
              tooltip={`${entry.title} · ${host.name}`}
              meta={(counts.topics[entry.id] ?? 0) > 0 ? <StatusGlyph status="needs-you" size={12} /> : undefined}
              className="hover:bg-(--row-hover)"
              onClick={() => open(entry.id)}
            />
          ))}
      </div>
    </>
  )
}

/** The host on screen's topics, folders, New topic and Channels. */
function HostChats({
  topics,
  topic,
  counts,
  hostName,
  before,
  after,
}: {
  topics: RamuTopic[]
  topic: RamuTopic | null
  counts: HostCounts
  /** The name its main chat's row shows. */
  hostName: string
  /** Other hosts' chats, before and after this host's in the fixed host order. */
  before: ReactNode
  after: ReactNode
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  // The sidebar stays in every place, so a chat shows as chosen only while Ramu's chat is the page on screen; a thread
  // opened from the list below (or from a chat) takes the center, and choosing a chat puts the chat back.
  const onRamu = sectionOf(ws.ui.sidebar) === 'ramu'
  const threadOpen = onRamu && !!ws.ui.activeTaskId
  const openChat = (topicId: string | null) => {
    selectTopic(host.id, topicId)
    if (threadOpen || !onRamu) ws.showSection('ramu', null)
  }
  const kinds = useChannelKinds(host.id, host.status !== 'offline' && topics.some(isChannelTopic))
  const calls = useTopicCalls()
  const newTopic = (folderId: string | null = null) => void calls.createNew(folderId)
  useEffect(() => {
    const open = () => newTopic()
    window.addEventListener('ramu:new-topic', open)
    return () => window.removeEventListener('ramu:new-topic', open)
  })
  // Every chat row keeps its second line, so rows don't change height while a host loads or switches.
  const waiting = host.status === 'offline' ? t('Offline') : t('Loading…')
  // A chat is ongoing: its line says what it does while it works or needs the person, otherwise when it was last
  // active. Replies not seen yet show as the row's dot.
  const status = (task: Task | undefined) => {
    if (!task) return waiting
    const state = chatRowStatus(task, task.goalState)
    return state ? t(state.short, state.values) : timeAgo(task.lastActiveAt)
  }
  const topicStatus = (entry: RamuTopic) => status(ws.task(entry.taskId))
  const unread = (entry: RamuTopic) => topicUnread(entry, ws.unread, (taskId) => ws.task(taskId))
  const folders = useTopicFolders(host.id, host.status !== 'offline').data ?? []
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
  const row = (id: string, depth = 0) => {
    const entry = byId.get(id)!
    const kind = entry.channels.map((binding) => kinds.get(binding.channelId)).find(Boolean)
    return (
      <TopicRow
        key={entry.id}
        topic={entry}
        draggable={!viewOnly}
        depth={depth}
        icon={
          <TopicIcon goal={ws.task(entry.taskId)?.goalState?.status === 'active'}>
            {kind ? (
              <BrandIcon brand={kind} size={13} />
            ) : entry.icon ? (
              <span className="text-[13px] leading-none">{entry.icon}</span>
            ) : isChannelTopic(entry) ? (
              <MessagesSquare />
            ) : (
              <Hash />
            )}
          </TopicIcon>
        }
        status={topicStatus(entry)}
        active={ws.task(entry.taskId)?.lastActiveAt}
        attention={(counts.topics[entry.id] ?? 0) > 0}
        unread={unread(entry)}
        selected={onRamu && topic?.id === entry.id && !threadOpen}
        onOpen={() => {
          if (!dragged.current) openChat(entry.id)
        }}
      />
    )
  }
  return (
    <>
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={() => (dragged.current = true)}
        onDragCancel={dragDone}
        onDragEnd={drop}
      >
        {/* One Chats block: each host's main chat with its topics indented under it; for the host on screen, topics
          in no folder first, then folders with their topics under them. */}
        <ListGroup id="ramu-topics" title={t('Chats')}>
          {before}
          <HostRow
            name={hostName}
            online={host.status !== 'offline'}
            waiting={counts.main > 0}
            selected={onRamu && !topic && !threadOpen}
            onOpen={() => openChat(null)}
            onNewTopic={viewOnly ? undefined : () => newTopic()}
          />
          {/* With no topics yet, the empty block takes back the gap above it, so the rows below don't shift. */}
          <div className={cn(HOST_TOPICS_CLASS, !layout.top.length && !layout.folders.length && '-mt-0.5')}>
            {/* A topic dragged out of a channel group lands here even while the host has no other topic. */}
            <DropArea id="top">
              <SortableContext items={layout.top.map(topicKey)} strategy={verticalListSortingStrategy}>
                {layout.top.map((id) => row(id))}
              </SortableContext>
            </DropArea>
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
                  onNewTopic={() => newTopic(entry.id)}
                >
                  <SortableContext items={entry.topicIds.map(topicKey)} strategy={verticalListSortingStrategy}>
                    {entry.topicIds.map((id) => row(id, 1))}
                  </SortableContext>
                </FolderGroup>
              ))}
            </SortableContext>
          </div>
          {after}
        </ListGroup>
        {layout.channels.length > 0 && (
          <ListGroup id="ramu-channel-topics" title={t('Channels')} count={layout.channels.length}>
            <SortableContext items={layout.channels.map(topicKey)} strategy={verticalListSortingStrategy}>
              {layout.channels.map(row)}
            </SortableContext>
          </ListGroup>
        )}
      </DndContext>
    </>
  )
}

/** How many finished threads the sidebar opens to; the rest are in Work. */
const CHAT_FINISHED_LIMIT = 6

/**
 * The threads the chat on screen looks after: a topic's own threads, or for the main chat the ones no topic holds. A
 * thread belongs to one chat, so its reports go to one place; the main chat still sees them all.
 *
 * One line each: what needs the person leads, then what runs. Finished threads settle into one row that opens on
 * them, and a thread whose work landed (its pull request merged, or pushed onto main) leaves; Work still lists it.
 * Opening one keeps Ramu's page around it, so the chat is one click back.
 */
function ChatThreads({ topic, topics }: { topic: RamuTopic | null; topics: RamuTopic[] }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const [finishedOpen, setFinishedOpen] = useState(false)
  const inTopics = new Set(topics.flatMap((entry) => entry.threadIds))
  const own = topic ? threadsOfTopic(ws.tasks, topic) : ws.tasks.filter((task) => !inTopics.has(task.id))
  const groups = chatThreadGroups(own.filter((task) => !isRamuChat(task)))
  const total = groups.reduce((sum, group) => sum + group.threads.length, 0)
  const onRamu = sectionOf(ws.ui.sidebar) === 'ramu'
  const row = (task: Task) => {
    const state = threadStatus(task, ws.unread.has(task.id), task.goalState)
    const line = chatThreadLine(task)
    const detail = line ? [t(line.label, line.values), line.detail].filter(Boolean).join(' ') : undefined
    return (
      <Row
        key={task.id}
        height="nav"
        lead={<StatusGlyph status={state ? statusKind(state) : 'idle'} size={14} />}
        title={task.title}
        meta={timeAgo(task.lastActiveAt)}
        tooltip={detail ? `${task.title}\n${detail}` : task.title}
        selected={onRamu && ws.ui.activeTaskId === task.id}
        className={cn('hover:bg-(--row-hover)', ws.unread.has(task.id) && '[&_.row-title]:font-medium')}
        onClick={() => openThread(ws, host.id, task.id, originOfSection('ramu', topic?.id ?? null))}
      />
    )
  }
  const finished = groups.find((group) => group.key === 'finished')?.threads ?? []
  const live = groups.filter((group) => group.key !== 'finished').flatMap((group) => group.threads)
  return (
    <ListGroup
      id="ramu-chat-threads"
      title={topic ? t('Threads in this topic') : t('Threads it looks after')}
      count={total}
    >
      {/* The group stays with a quiet line while the chat has no threads, so the list doesn't jump between chats. */}
      {!total && (
        <p className="m-0 flex h-(--row-nav) items-center px-2 text-[length:var(--font-caption)] text-muted-foreground">
          {topic ? t('No threads in this topic yet') : t('No threads yet')}
        </p>
      )}
      {live.map(row)}
      {finished.length > 0 && (
        <>
          <Row
            height="nav"
            lead={<StatusGlyph status="done" size={14} label={null} />}
            title={<span className="text-muted-foreground">{t('Finished')}</span>}
            meta={
              <span className="flex items-center gap-1">
                {finished.length}
                <ChevronRight
                  aria-hidden
                  className={cn('size-3.5 flex-none transition-transform', finishedOpen && 'rotate-90')}
                />
              </span>
            }
            aria-expanded={finishedOpen}
            aria-controls="ramu-chat-finished"
            className="hover:bg-(--row-hover)"
            onClick={() => setFinishedOpen(!finishedOpen)}
          />
          <div id="ramu-chat-finished" className="flex flex-col gap-0.5 pl-3" hidden={!finishedOpen}>
            {finishedOpen && finished.slice(0, CHAT_FINISHED_LIMIT).map(row)}
            {finishedOpen && finished.length > CHAT_FINISHED_LIMIT && (
              <Row
                height="nav"
                title={<span className="text-muted-foreground">{t('All {0} in Work', { 0: finished.length })}</span>}
                className="hover:bg-(--row-hover)"
                // Work's list follows the chat chosen here, so it opens on exactly these threads.
                onClick={() => ws.showSection('projects')}
              />
            )}
          </div>
        </>
      )}
    </ListGroup>
  )
}

/** The + on the Topics header and on a folder's header, shown while the header is pointed at or focused. */
function NewTopicButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={cn(ICON_BUTTON_CLASS, 'opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100')}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Plus size={14} />
    </Button>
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
  // Room to drop into only while something is dragged, so an empty area takes no space at rest.
  const dragging = !!useDndContext().active
  return (
    <div ref={setNodeRef} className={cn('flex flex-col gap-0.5', dragging && 'min-h-1')}>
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
  onNewTopic,
  children,
}: {
  folder: TopicFolder
  count: number
  place: { index: number; of: number }
  moveTo: (index: number) => void
  /** Starts a topic that goes into this folder. */
  onNewTopic: () => void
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
            // As on the Topics header: its + and ⋯ show while the pointer or focus is on the header.
            <span className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/head:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100">
              <NewTopicButton label={t('New topic in {0}', { 0: folder.title })} onClick={onNewTopic} />
              <Menu label={t('Folder options')} icon={<Ellipsis size={14} />} align="end" items={items} />
            </span>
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
  draggable,
  depth,
  icon,
  status,
  active,
  attention,
  unread,
  selected,
  onOpen,
}: {
  topic: RamuTopic
  draggable: boolean
  /** 1 for a topic in a folder, so it sits indented under the folder's header. */
  depth: number
  icon: React.ReactNode
  /** How its chat stands, in the row's tooltip. */
  status: string | undefined
  /** When its chat was last active, the row's meta. */
  active: number | undefined
  attention: boolean
  unread: boolean
  selected: boolean
  onOpen: () => void
}) {
  const { items, dialogs } = useTopicMenu(topic)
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
      style={{ transform: CSS.Translate.toString(transform), transition, paddingLeft: depth * 14 }}
    >
      <Row
        height="nav"
        lead={icon}
        title={topic.title}
        tooltip={status ? `${topic.title}\n${status}` : topic.title}
        meta={
          attention ? (
            <StatusGlyph status="needs-you" size={12} />
          ) : unread ? (
            <span className="block size-1.5 rounded-full bg-muted-foreground">
              <span className="sr-only">{t('Unread')}</span>
            </span>
          ) : active ? (
            timeAgo(active)
          ) : undefined
        }
        selected={selected}
        // The menu takes the meta's place only while it shows, so at rest the times line up down the sidebar.
        className={cn(
          'hover:bg-(--row-hover)',
          unread && !attention && '[&_.row-title]:font-medium',
          items.length &&
            'group-hover/topic:[&_.row-meta]:invisible group-focus-within/topic:[&_.row-meta]:invisible group-has-[[aria-expanded=true]]/topic:[&_.row-meta]:invisible',
        )}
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
