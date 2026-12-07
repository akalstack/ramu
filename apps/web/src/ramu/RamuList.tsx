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
import type { Computer, RamuTopic, Task, TopicFolder } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { chatRowStatus } from '@ramu/shared/chat/threadStatus'
import { BrandIcon } from '@/components/brand-icon'
import { DeviceIcon } from '@/components/device-icon'
import { Button } from '@/components/desktop-button'
import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { ChevronDown, ChevronRight, Ellipsis, Folder, Hash, Layers, MessagesSquare, Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup, ListRow, SectionList } from '../navigation/SectionLayout'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { threadProjectName } from '../sidebar/projects/threadLists'
import { chatThreadGroups, chatThreadLine } from '@ramu/shared/chat/chatThreads'
import { isRamuChat, threadsOfTopic } from '@ramu/shared/workThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { topicUnread } from './channelTopics'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostStore, useWorkspace, useWorkspaceOf } from '../workspace/workspace'
import { ownHostId } from '../hosts'
import { Collapse } from '../sidebar/projects/Collapse'
import { useRamuChat } from './RamuPage'
import { NewTopicDialog, TopicNameDialog, useTopicCalls, useTopicMenu } from './TopicTabs'
import { selectTopic, useRamuTopics, useTopicFolders } from './topics'
import { hostGroupKeys, hostGroupOpen, keepHostGroupsOpen, ramuHosts } from './hostGroups'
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
 * line, with a red dot while something in it waits on the person and a grey one for news not seen yet. With several
 * hosts connected, each host's chats sit under its own heading: they live on that host and its chat agent works on that
 * host's files, so they stay separate conversations.
 */
export function RamuList({ topics, topic }: { topics: RamuTopic[]; topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const computers = useComputers()?.computers ?? []
  const hosts = ramuHosts(computers, ownHostId(), host.id)
  const { model } = useNeedsYouModel({ everyHost: true })
  const shown = <HostChats topics={topics} topic={topic} counts={topicNeedsYou(model, host.id)} shown />
  return (
    // The rail already says this is the chat, so the list has no visible heading.
    <SectionList label={t('Chat')}>
      {hosts.length > 1
        ? hosts.map((computer) => (
            <HostGroup
              key={computer.id}
              computer={computer}
              shown={computer.id === host.id}
              counts={topicNeedsYou(model, computer.id)}
            >
              {computer.id === host.id ? shown : null}
            </HostGroup>
          ))
        : shown}
      <ChatThreads topic={topic} topics={topics} />
    </SectionList>
  )
}

type HostCounts = ReturnType<typeof topicNeedsYou>

/**
 * One host's chats under a heading that opens and closes it, remembered per host in the window's own store. The host on
 * screen draws `children`; another host's chats read and act through that host's own store.
 */
function HostGroup({
  computer,
  shown,
  counts,
  children,
}: {
  computer: Computer
  shown: boolean
  counts: HostCounts
  children: ReactNode
}) {
  useLanguage()
  const active = useWorkspace()
  const chrome = useWorkspaceOf(ownHostId()) ?? active
  const needsYou = counts.main > 0 || Object.values(counts.topics).some((count) => count > 0)
  const open = hostGroupOpen(chrome.ui.collapsed ?? [], computer.id, { shown, needsYou })
  const keys = hostGroupKeys(computer.id)
  const toggle = () => {
    chrome.setExpanded(keys.opened, open)
    chrome.setExpanded(keys.closed, !open)
  }
  const id = `ramu-host-${computer.id}`
  return (
    <div>
      <div className="flex min-h-8 items-center px-1 pt-3 pb-1 first:pt-1">
        <SidebarDisclosureButton
          className="w-full justify-start gap-1.5 px-1 py-0.5 text-[length:var(--font-caption)]"
          aria-expanded={open}
          aria-controls={id}
          onClick={toggle}
        >
          <DeviceIcon name={computer.name} size={13} />
          <span className="min-w-0 truncate">{computer.name}</span>
          <ChevronDown
            size={12}
            aria-hidden="true"
            className={cn('flex-none transition-transform', !open && '-rotate-90')}
          />
          {!open && needsYou && (
            <span className="ml-auto size-1.5 flex-none rounded-full bg-bad">
              <span className="sr-only">{t('Needs you')}</span>
            </span>
          )}
        </SidebarDisclosureButton>
      </div>
      <Collapse open={open} id={id} className="flex flex-col gap-0.5">
        {shown ? (
          children
        ) : (
          <HostStore host={computer.id}>
            <OtherHostChats counts={counts} />
          </HostStore>
        )}
      </Collapse>
    </div>
  )
}

/** Another host's chats: its own topics, and a row chosen here brings that host on screen with that chat open. */
function OtherHostChats({ counts }: { counts: HostCounts }) {
  const host = useHost()
  const topics = useRamuTopics(host.id, host.status === 'connected').data ?? []
  return <HostChats topics={topics} topic={null} counts={counts} shown={false} />
}

/** One host's main chat, topics, folders, New topic and Channels, acting on the host of the `HostProvider` above. */
function HostChats({
  topics,
  topic,
  counts,
  shown,
}: {
  topics: RamuTopic[]
  topic: RamuTopic | null
  counts: HostCounts
  /** Whether this is the host on screen; another host's rows never show as chosen and open by switching to it. */
  shown: boolean
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { select, activeHost } = useHostSelection()
  const chrome = useWorkspaceOf(ownHostId()) ?? ws
  // A thread opened from the list below (or from a chat) shows in the center; choosing a chat puts the chat back.
  const threadOpen = shown && !!ws.ui.activeTaskId
  const openChat = (topicId: string | null) => {
    if (!shown) {
      for (const key of keepHostGroupsOpen(chrome.ui.collapsed ?? [], [activeHost, host.id]))
        chrome.setExpanded(key, false)
      select(host.id, { kind: 'ramu' })
    }
    selectTopic(host.id, topicId)
    if (threadOpen) ws.showSection('ramu', null)
  }
  const main = useRamuChat(host.status !== 'offline')
  const kinds = useChannelKinds(host.id, host.status !== 'offline' && topics.some(isChannelTopic))
  const [creating, setCreating] = useState<{ folderId: string | null } | null>(null)
  useEffect(() => {
    if (!shown) return
    const open = () => setCreating({ folderId: null })
    window.addEventListener('ramu:new-topic', open)
    return () => window.removeEventListener('ramu:new-topic', open)
  }, [shown])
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
          kind ? (
            <BrandIcon brand={kind} size={13} />
          ) : entry.icon ? (
            <span className="text-[13px] leading-none">{entry.icon}</span>
          ) : isChannelTopic(entry) ? (
            <MessagesSquare />
          ) : (
            <Hash />
          )
        }
        status={topicStatus(entry)}
        attention={(counts.topics[entry.id] ?? 0) > 0}
        unread={unread(entry)}
        selected={shown && topic?.id === entry.id && !threadOpen}
        onOpen={() => {
          if (!dragged.current) openChat(entry.id)
        }}
      />
    )
  }
  const mainTask = main.data?.taskId ? ws.task(main.data.taskId) : undefined
  // Folder and Channels groups keep their open state apart per host.
  const groupId = (id: string) => (shown ? id : `${id}-${host.id}`)
  return (
    <>
      <ListRow
        icon={<Layers />}
        title={t('Main chat')}
        status={status(mainTask)}
        attention={counts.main > 0}
        selected={shown && !topic && !threadOpen}
        onClick={() => openChat(null)}
      />
      <DndContext
        sensors={sensors}
        collisionDetection={collisions}
        onDragStart={() => (dragged.current = true)}
        onDragCancel={dragDone}
        onDragEnd={drop}
      >
        {/* One Topics block: topics in no folder first, then folders with their topics indented under them. With
          nothing in it yet, one quiet New topic row stands in for the whole block. */}
        {layout.top.length || layout.folders.length ? (
          <ListGroup
            id={groupId('ramu-topics')}
            title={t('Topics')}
            count={layout.top.length + layout.folders.reduce((sum, entry) => sum + entry.topicIds.length, 0)}
            actions={
              !viewOnly && <NewTopicButton label={t('New topic')} onClick={() => setCreating({ folderId: null })} />
            }
          >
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
                  onNewTopic={() => setCreating({ folderId: entry.id })}
                >
                  <SortableContext items={entry.topicIds.map(topicKey)} strategy={verticalListSortingStrategy}>
                    {entry.topicIds.map((id) => row(id, 1))}
                  </SortableContext>
                </FolderGroup>
              ))}
            </SortableContext>
          </ListGroup>
        ) : (
          <>
            <ListRow
              icon={<Plus />}
              title={t('New topic')}
              className="text-muted-foreground"
              onClick={() => setCreating({ folderId: null })}
            />
            {/* A topic dragged out of a channel group still has somewhere to land. */}
            <DropArea id="top">{null}</DropArea>
          </>
        )}
        {layout.channels.length > 0 && (
          <ListGroup id={groupId('ramu-channel-topics')} title={t('Channels')} count={layout.channels.length}>
            <SortableContext items={layout.channels.map(topicKey)} strategy={verticalListSortingStrategy}>
              {layout.channels.map(row)}
            </SortableContext>
          </ListGroup>
        )}
      </DndContext>
      {creating && (
        <NewTopicDialog
          onClose={() => setCreating(null)}
          onCreated={(created) => {
            // A topic made from a folder's + goes into that folder.
            const into = creating.folderId
            const next =
              into &&
              dropTopic(
                { ...layout, top: [...layout.top, created.id] },
                created.id,
                { kind: 'folder', id: into },
                () => false,
              )
            if (next) void calls.arrange(next)
            // A topic made on another host opens there, so that host comes on screen with it.
            if (!shown) select(host.id, { kind: 'ramu' })
          }}
        />
      )}
    </>
  )
}

/** How many finished threads the chat's list opens to; the rest are in Threads. */
const CHAT_FINISHED_LIMIT = 6

/**
 * Shortcuts to the threads the chat on screen looks after: a topic's own threads, or for the main chat the ones no topic
 * holds. Each is the thread list's own row, so opening one moves to Threads with it open, and its one-click answer works
 * here too. A thread belongs to one chat, so its reports go to one place; the main chat still sees them all.
 *
 * What needs the person leads, then what runs; finished threads fold into one line, and a thread that delivered its
 * work leaves a day later. Rows say what each thread does now or how it ended rather than its branch, and name their
 * project only when the rows' projects differ, since the section is already this host's.
 */
function ChatThreads({ topic, topics }: { topic: RamuTopic | null; topics: RamuTopic[] }) {
  useLanguage()
  const ws = useWorkspace()
  const [finishedOpen, setFinishedOpen] = useState(false)
  const inTopics = new Set(topics.flatMap((entry) => entry.threadIds))
  const own = topic ? threadsOfTopic(ws.tasks, topic) : ws.tasks.filter((task) => !inTopics.has(task.id))
  const groups = chatThreadGroups(
    own.filter((task) => !isRamuChat(task)),
    Date.now(),
  )
  const total = groups.reduce((sum, group) => sum + group.threads.length, 0)
  if (!total) return null
  const listed = groups.flatMap((group) => group.threads)
  const oneProject = listed.every((task) => task.projectId === listed[0]!.projectId)
  const row = (task: Task) => {
    const line = chatThreadLine(task)
    return (
      <TaskRow
        key={task.id}
        task={task}
        hideHost
        projectName={oneProject ? undefined : threadProjectName(ws.projects, task.projectId)}
        line={
          line && {
            text: [t(line.label, line.values), line.detail].filter(Boolean).join(' '),
            ...(line.tone === 'bad' ? { tone: 'bad' as const } : {}),
          }
        }
      />
    )
  }
  let shown = 0
  return (
    <ListGroup
      id="ramu-chat-threads"
      title={topic ? t('Threads in this topic') : t('Threads it looks after')}
      count={total}
    >
      {groups.map((group) => {
        if (group.key !== 'finished') {
          shown += group.threads.length
          return (
            <div key={group.key} role="group" aria-label={t(group.label)} className="flex flex-col gap-0.5">
              <div className="px-2 pt-1 text-caption text-muted-foreground">{t(group.label)}</div>
              {group.threads.map(row)}
            </div>
          )
        }
        const rows = finishedOpen ? group.threads.slice(0, CHAT_FINISHED_LIMIT) : []
        shown += rows.length
        return (
          <div key={group.key} className="flex flex-col gap-0.5">
            <Button
              variant="tree"
              aria-expanded={finishedOpen}
              aria-controls="ramu-chat-finished"
              onClick={() => setFinishedOpen(!finishedOpen)}
              className="h-[30px] min-h-[30px] gap-1 pr-2 pl-2 text-caption leading-5 text-muted-foreground hover:bg-accent"
            >
              {t('Finished · {0}', { 0: group.threads.length })}
              <ChevronRight
                aria-hidden
                className={cn('size-3.5 flex-none transition-transform', finishedOpen && 'rotate-90')}
              />
            </Button>
            <div id="ramu-chat-finished" className="flex flex-col gap-0.5" hidden={!finishedOpen}>
              {rows.map(row)}
            </div>
          </div>
        )
      })}
      {total > shown && (
        <ListRow
          title={t('All {0} in Threads', { 0: total })}
          className="text-muted-foreground"
          // The Threads list follows the chat chosen here, so it opens on exactly these threads.
          onClick={() => ws.showSection('projects')}
        />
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
  status: string | undefined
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
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <ListRow
        icon={icon}
        depth={depth}
        title={topic.title}
        status={status}
        attention={attention}
        unread={unread}
        selected={selected}
        // The menu takes the dot's place only while it shows, so at rest the dot lines up with the main chat's.
        className={
          items.length
            ? 'group-hover/topic:pr-8 group-focus-within/topic:pr-8 group-has-[[aria-expanded=true]]/topic:pr-8'
            : undefined
        }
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
