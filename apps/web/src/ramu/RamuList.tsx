import { createContext, useContext, useEffect, useRef, useState, type HTMLAttributes, type ReactNode } from 'react'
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
import type { Computer, Project, RamuTopic, Task, TopicFolder } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { topicNeedsYou } from '@ramu/shared/needsYou'
import { chatRowStatus } from '@ramu/shared/chat/threadStatus'
import { originOfSection } from '@ramu/shared/navigation'
import { sectionOf } from '@ramu/shared/sections'
import { BrandIcon } from '@/components/brand-icon'
import { Button } from '@/components/desktop-button'
import { ChevronDown, Ellipsis, Folder, Hash, MessageSquare, MessagesSquare, Monitor, Plus } from '@/icons'
import { TopicIcon } from './TopicSettings'
import { t, useLanguage } from '../i18n'
import { Menu, timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup } from '../navigation/SectionLayout'
import { Row } from '@/components/list-row'
import { SearchField } from '@/components/search-field'
import { openThread } from '../navigation/openThread'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { isMainChat, isRamuChat, mainChatTitle, threadsOfTopic } from '@ramu/shared/workThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { isChannelTopic, listLayout } from '@ramu/shared/topicList'
import { topicUnread } from './channelTopics'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostScope, useWorkspace, type WorkspaceApi } from '../workspace/workspace'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { useHostThreads } from '../work/hostThreads'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { NO_PROJECT } from '@ramu/shared/types'
import { ownHostId } from '../hosts'
import { TopicNameDialog, useMainChatMenu, useTopicCalls, useTopicMenu } from './TopicTabs'
import { selectTopic, useRamuTopics, useTopicFolders } from './topics'
import { openTopicDraft } from './topicDraft'
import { moveHost, ramuHosts } from './hostGroups'
import { deviceStorage } from '../deviceStorage'
import { dropFolder, dropTopic } from './topicLayout'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useAddProject } from '../workspace/addProject'
import { newThreadItems } from '../work/newThreadItems'
import { useSidebarExpansion } from '../sidebar/projects/sidebarExpansion'
import { Collapse } from '../sidebar/projects/Collapse'
import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { chatThreadList, chatThreadsKey, chatThreadsOpen, unfoldsForThread } from './chatFold'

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
 * The sidebar's chats as one tree, every paired host in a fixed order (this host first). Under each host its main chat
 * and its topics sit side by side, each with the threads it looks after under it, then its Channels. With more than
 * one host each host is a group of its own; with one, the group is just Chats. Nothing waits behind a switch, and
 * nothing moves when another chat is chosen. The filter on top narrows the tree to the chats and threads that match.
 */
export function RamuList({ topics, topic }: { topics: RamuTopic[]; topic: RamuTopic | null }) {
  useLanguage()
  const host = useHost()
  const own = ownHostId()
  const [order, setOrder] = useHostOrder()
  const hosts = ramuHosts(useComputers()?.computers ?? [], own, order)
  const many = hosts.length > 1
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const ids = hosts.map((entry) => entry.id)
  const { model } = useNeedsYouModel({ everyHost: true })
  const [query, setQuery] = useState('')
  const shown = (name: string) => (
    <HostChats
      key={host.id}
      topics={topics}
      topic={topic}
      counts={topicNeedsYou(model, host.id)}
      title={many ? name : t('Chats')}
      many={many}
      query={query}
    />
  )
  return (
    <div className="flex flex-col gap-0.5" aria-label={t('Chats')} role="group">
      <div className="pb-1.5">
        <SearchField value={query} onChange={setQuery} label={t('Filter chats and threads')} size="sm" />
      </div>
      {hosts.some((entry) => entry.id === host.id) ? (
        // With several hosts each group's title drags it to another place in the list; the order stays on this device.
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (over && active.id !== over.id) setOrder(moveHost(ids, String(active.id), String(over.id)))
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {hosts.map((entry) => (
              <SortableHost key={entry.id} id={entry.id} disabled={!many}>
                {entry.id === host.id ? (
                  shown(entry.name)
                ) : (
                  <OtherHostChats host={entry} counts={topicNeedsYou(model, entry.id)} query={query} />
                )}
              </SortableHost>
            ))}
          </SortableContext>
        </DndContext>
      ) : (
        shown(t('This host'))
      )}
    </div>
  )
}

/** Where the person dragged the host groups, kept on this device (every window here follows). */
const HOST_ORDER_KEY = 'ramu.chats.host-order'

function readHostOrder(): string[] {
  try {
    const value: unknown = JSON.parse(deviceStorage.getItem(HOST_ORDER_KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

function useHostOrder(): [string[], (order: string[]) => void] {
  const [order, setOrder] = useState(readHostOrder)
  useEffect(
    () =>
      deviceStorage.subscribe((key) => {
        if (key === HOST_ORDER_KEY) setOrder(readHostOrder())
      }),
    [],
  )
  const save = (next: string[]) => {
    setOrder(next)
    try {
      deviceStorage.setItem(HOST_ORDER_KEY, JSON.stringify(next))
    } catch {
      /* Kept for this session. */
    }
  }
  return [order, save]
}

/** The drag handlers for a host group's title, from the group it sits in. */
const HostHandle = createContext<HTMLAttributes<HTMLDivElement> | undefined>(undefined)

/** One host's group in the list, dragged by its title to another place. */
function SortableHost({ id, disabled, children }: { id: string; disabled: boolean; children: ReactNode }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id, disabled })
  return (
    <div
      ref={setNodeRef}
      className={cn('relative', isDragging && 'z-10 opacity-80')}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <HostHandle.Provider value={disabled ? undefined : { ...attributes, ...listeners, role: undefined }}>
        {children}
      </HostHandle.Provider>
    </div>
  )
}

/** Whether a name matches the sidebar's filter; everything does while it is empty. */
const matches = (text: string, query: string) =>
  !query.trim() || text.toLowerCase().includes(query.trim().toLowerCase())

type HostCounts = ReturnType<typeof topicNeedsYou>

/**
 * A host's main chat, beside its topics. What waits on the person there shows at its end, else its unread dot. `menu`
 * gives it the main chat's actions, on the host on screen.
 */
function MainChatRow({
  fold,
  name,
  waiting,
  unread,
  selected,
  menu,
  onOpen,
}: {
  fold: ChatFold
  /** The name the person gave it, if any. */
  name?: string | null
  waiting: boolean
  unread?: boolean
  selected?: boolean
  menu?: { items: MenuEntry[]; dialogs: ReactNode }
  onOpen: () => void
}) {
  useLanguage()
  const items = menu?.items ?? []
  const context = useContextMenu(t('Main chat options'), items)
  return (
    <div className={cn(CHAT_ROW_CLASS, 'group/main', fold.className)}>
      {fold.toggle}
      <Row
        height="nav"
        lead={<MessageSquare size={15} strokeWidth={1.6} />}
        title={name || t('Main chat')}
        meta={
          waiting ? (
            <StatusGlyph status="needs-you" size={12} />
          ) : unread ? (
            <span className="block size-1.5 rounded-full bg-muted-foreground">
              <span className="sr-only">{t('Unread')}</span>
            </span>
          ) : undefined
        }
        selected={selected}
        className={cn(
          'hover:bg-(--row-hover)',
          unread && !waiting && '[&_.row-title]:font-medium',
          // Only the open menu hides the meta; the chevron that folds the threads is expanded too.
          items.length &&
            'group-hover/main:[&_.row-meta]:invisible group-focus-within/main:[&_.row-meta]:invisible group-has-[[aria-expanded=true]:not(.chat-fold)]/main:[&_.row-meta]:invisible',
        )}
        onClick={onOpen}
        onContextMenu={items.length ? context.onContextMenu : undefined}
        onKeyDown={items.length ? context.onKeyDown : undefined}
      />
      {items.length > 0 && (
        <span className="absolute top-1/2 right-1 hidden -translate-y-1/2 group-hover/main:flex group-focus-within/main:flex has-[[aria-expanded=true]]:flex">
          <Menu label={t('Main chat options')} icon={<Ellipsis size={14} />} align="end" items={items} />
        </span>
      )}
      {context.menu}
      {menu?.dialogs}
    </div>
  )
}

/**
 * A chat's row stays under its host's title while its threads scroll under it, until the next chat takes its place. Its
 * fill is the sidebar's, so the rows scrolling by don't show through; a chosen or pointed-at row paints over it.
 */
const CHAT_ROW_CLASS = 'sticky top-8 z-[1] bg-(--sidebar)'

/** The indent of a chat's threads under its row. */
const THREADS_UNDER_CLASS = 'flex flex-col gap-0.5 pt-1 pl-4 empty:hidden'

/** The quiet label over a host's Channels, inside its group. */
function ChannelsLabel() {
  useLanguage()
  return (
    <div className="flex h-7 items-end px-2 pb-1 text-[length:var(--font-caption)] text-muted-foreground">
      {t('Channels')}
    </div>
  )
}

/** A host's group title: its name, and that it is offline when it is. */
const hostTitle = (host: Computer) => (host.status === 'offline' ? t('{0} · offline', { 0: host.name }) : host.name)

/**
 * Another host's chats: its main chat and topics with their threads, then its Channels. Choosing one brings that host's
 * chat on screen, with its folders.
 */
function OtherHostChats({ host, counts, query }: { host: Computer; counts: HostCounts; query: string }) {
  useLanguage()
  const { select } = useHostSelection()
  const handle = useContext(HostHandle)
  // The host's threads from its store once loaded, else from its last known overview, so they list before it is opened.
  const source = useHostThreads([host])[0]!
  const all = useRamuTopics(host.id, host.status !== 'offline').data ?? []
  const open = (topicId: string | null) => {
    selectTopic(host.id, topicId)
    select(host.id, { kind: 'ramu' })
  }
  const openTask = (taskId: string) => select(host.id, { kind: 'task', taskId })
  const visible = all.filter(
    (entry) => matches(entry.title, query) || chatThreads(source.tasks, entry, all, query).length > 0,
  )
  const chat = (entry: RamuTopic) => (
    <ChatSection
      key={entry.id}
      source={source}
      host={host.id}
      chat={entry}
      topics={all}
      query={query}
      onOpen={openTask}
      head={(fold) => (
        <div className={cn(CHAT_ROW_CLASS, fold.className)}>
          {fold.toggle}
          <Row
            height="nav"
            lead={
              <TopicIcon goal={false}>
                {entry.icon ? (
                  <span className="text-[13px] leading-none">{entry.icon}</span>
                ) : isChannelTopic(entry) ? (
                  <MessagesSquare />
                ) : (
                  <Hash />
                )}
              </TopicIcon>
            }
            title={entry.title}
            meta={(counts.topics[entry.id] ?? 0) > 0 ? <StatusGlyph status="needs-you" size={12} /> : undefined}
            className="hover:bg-(--row-hover)"
            onClick={() => open(entry.id)}
          />
        </div>
      )}
    />
  )
  const channels = visible.filter(isChannelTopic)
  return (
    <ListGroup
      id={`chats:${host.id}`}
      sticky
      handle={handle}
      title={hostTitle(host)}
      icon={Monitor}
      actions={
        host.status === 'connected' && (
          <HostNewMenu
            hostId={host.id}
            hostName={host.name}
            projects={source.projects}
            onNewTopic={() => {
              openTopicDraft(host.id)
              select(host.id, { kind: 'ramu' })
            }}
          />
        )
      }
    >
      <ChatSection
        source={source}
        host={host.id}
        chat={null}
        topics={all}
        query={query}
        onOpen={openTask}
        head={(fold) => (
          <MainChatRow
            fold={fold}
            name={mainChatTitle(source.tasks)}
            waiting={counts.main > 0}
            onOpen={() => open(null)}
          />
        )}
      />
      {visible.filter((entry) => !isChannelTopic(entry)).map(chat)}
      {channels.length > 0 && (
        <>
          <ChannelsLabel />
          {channels.map(chat)}
        </>
      )}
    </ListGroup>
  )
}

/** The host on screen's topics, folders, New topic and Channels. */
function HostChats({
  topics,
  topic,
  counts,
  title,
  many,
  query,
}: {
  topics: RamuTopic[]
  topic: RamuTopic | null
  counts: HostCounts
  /** The group's title: the host's name, or Chats with one host. */
  title: string
  /** More than one host is paired, so the group is this host's, marked with a computer. */
  many: boolean
  /** The sidebar's filter. */
  query: string
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const handle = useContext(HostHandle)
  const hostName = useComputers()?.computers.find((entry) => entry.id === host.id)?.name ?? ''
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
  const mainTask = ws.tasks.find(isMainChat)
  const mainMenu = useMainChatMenu({ taskId: mainTask?.id ?? null, name: mainTask ? mainChatTitle([mainTask]) : null })
  const folders = useTopicFolders(host.id, host.status !== 'offline').data ?? []
  const { viewOnly } = useHostWriteAccess()
  const filtering = !!query.trim()
  const layout = listLayout(
    filtering
      ? topics.filter((entry) => matches(entry.title, query) || chatThreads(ws.tasks, entry, topics, query).length > 0)
      : topics,
    folders,
  )
  // A filtered list hides the empty folders.
  if (filtering) layout.folders = layout.folders.filter((entry) => entry.topicIds.length > 0)
  const openTask = (taskId: string, chat: RamuTopic | null) =>
    openThread(ws, host.id, taskId, originOfSection('ramu', chat?.id ?? null))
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
      <ChatSection
        key={entry.id}
        source={{ store: ws, tasks: ws.tasks, projects: ws.projects }}
        chat={entry}
        topics={topics}
        query={query}
        indent={depth * 14}
        selected={onRamu ? ws.ui.activeTaskId : null}
        onOpen={(taskId) => openTask(taskId, entry)}
        head={(fold) => (
          <div className={cn(CHAT_ROW_CLASS, fold.className)}>
            {fold.toggle}
            <TopicRow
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
          </div>
        )}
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
        {/* The host's group: its main chat and topics side by side, each with its threads under it; topics in no
          folder first, then folders with their topics under them; then its Channels. */}
        <ListGroup
          id={`chats:${host.id}`}
          sticky
          handle={handle}
          title={title}
          icon={many ? Monitor : undefined}
          actions={
            !viewOnly && (
              <HostNewMenu
                hostId={host.id}
                hostName={hostName}
                projects={host.status !== 'offline' ? ws.projects : []}
                onNewTopic={() => newTopic()}
              />
            )
          }
        >
          <ChatSection
            source={{ store: ws, tasks: ws.tasks, projects: ws.projects }}
            chat={null}
            topics={topics}
            query={query}
            selected={onRamu ? ws.ui.activeTaskId : null}
            onOpen={(taskId) => openTask(taskId, null)}
            head={(fold) => (
              <MainChatRow
                fold={fold}
                name={mainChatTitle(ws.tasks)}
                waiting={counts.main > 0}
                unread={!!mainTask && ws.unread.has(mainTask.id)}
                menu={mainMenu}
                selected={onRamu && !topic && !threadOpen}
                onOpen={() => openChat(null)}
              />
            )}
          />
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
          {layout.channels.length > 0 && (
            <>
              <ChannelsLabel />
              <SortableContext items={layout.channels.map(topicKey)} strategy={verticalListSortingStrategy}>
                {layout.channels.map((id) => row(id))}
              </SortableContext>
            </>
          )}
        </ListGroup>
      </DndContext>
    </>
  )
}

/** A chat's own threads: a topic's, or for the main chat the ones no topic holds, matching the sidebar's filter. */
function chatThreads(tasks: Task[], chat: RamuTopic | null, topics: RamuTopic[], query: string): Task[] {
  const inTopics = new Set(topics.flatMap((entry) => entry.threadIds))
  const own = chat ? threadsOfTopic(tasks, chat) : tasks.filter((task) => !inTopics.has(task.id))
  return own.filter((task) => !isRamuChat(task) && matches(task.title, query))
}

/** What a chat's row gets from its section: the chevron that folds its threads, and the classes that make room for it. */
interface ChatFold {
  /** Laid over the row's icon, so the row needs a positioned box (a sticky one is). */
  toggle: ReactNode
  /** Hides the row's icon wherever the chevron shows in its place. */
  className: string
}

/**
 * A chat's row with the threads it looks after under it: what needs the person leads, then what runs, then what is
 * finished and not yet done, so the chat's live work is one look away. Done threads wait behind one quiet "N done" row
 * that lists them until the list is next loaded; archived threads stay out (Work lists them). A thread belongs
 * to one chat, so its reports go to one place. Opening one keeps Ramu's page around it, so the chat is one click back.
 * Each row is the app's one thread row, with its menu, renaming and actions. A chevron over the chat's icon folds its
 * threads away; the choice is kept per chat and host, and the row's needs-you mark rolls up its threads either way.
 */
function ChatSection({
  head,
  source,
  host,
  chat,
  topics,
  query,
  indent = 0,
  selected = null,
  onOpen,
}: {
  /** The chat's own row. */
  head: (fold: ChatFold) => ReactNode
  /** The host's threads and projects, and its store once loaded (another host's lists from its overview until then). */
  source: { store: WorkspaceApi | null; tasks: Task[]; projects: Project[] }
  /** Another host's chat: its rows act through that host. */
  host?: string
  chat: RamuTopic | null
  topics: RamuTopic[]
  query: string
  /** How far the threads sit in from the list's edge, under a topic in a folder. */
  indent?: number
  /** The thread on screen, when it is this host's. */
  selected?: string | null
  onOpen: (taskId: string) => void
}) {
  useLanguage()
  const scoped = useHost()
  const tree = useSidebarExpansion(host ?? scoped.id)
  const key = chatThreadsKey(chat?.id ?? null)
  const expanded = tree.isExpanded(key)
  const own = chatThreads(source.tasks, chat, topics, query).filter((task) => task.status !== 'archived')
  const ownIds = own.map((task) => task.id)
  const [more, setMore] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [moreDone, setMoreDone] = useState(false)
  const list = chatThreadList(own, { query, selected, moreLive: more, doneOpen, moreDone })
  const filtering = !!query.trim()
  // A thread opened from elsewhere unfolds its chat, so it shows in the list; the person can fold it again after.
  const unfold = unfoldsForThread(expanded, selected, ownIds)
  useEffect(() => {
    if (unfold) tree.setExpanded(key, true)
    // Only when another thread comes on screen, so folding the chat while its thread is open stays folded.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])
  const open = chatThreadsOpen(expanded, query)
  const label = chat ? chat.title : t('Main chat')
  const threadsId = `chat-threads-${host ?? scoped.id}-${chat?.id ?? 'main'}`
  const fold: ChatFold =
    own.length === 0
      ? { toggle: null, className: '' }
      : {
          toggle: (
            <SidebarDisclosureButton
              className="chat-fold absolute top-1/2 z-[1] size-[18px] -translate-y-1/2 justify-center p-0"
              style={{ left: 8 + indent }}
              aria-expanded={open}
              aria-controls={threadsId}
              aria-label={open ? t('Hide threads in {0}', { 0: label }) : t('Show threads in {0}', { 0: label })}
              title={open ? t('Hide threads') : t('Show threads')}
              onClick={() => tree.setExpanded(key, !open)}
            >
              <ChevronDown size={12} aria-hidden className={cn('transition-transform', !open && '-rotate-90')} />
            </SidebarDisclosureButton>
          ),
          // The chevron takes the icon's place while the row is pointed at or focused, and stays while folded.
          className: open
            ? '[&_.chat-fold]:opacity-0 [&:hover_.chat-fold]:opacity-100 [&:focus-within_.chat-fold]:opacity-100 [&:hover_.row-lead]:invisible [&:focus-within_.row-lead]:invisible'
            : '[&_.row-lead]:invisible',
        }
  const thread = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      projectName={task.projectId === NO_PROJECT ? undefined : threadProjectName(source.projects, task.projectId)}
      // A topic's own project is the same on most of its rows, so its icon shows only on the threads that differ.
      projectIcon={
        task.projectId === chat?.projects[0]?.id ? undefined : threadProjectIcon(source.projects, task.projectId)
      }
      hideHost
      chat={{ selected: selected === task.id, open: () => onOpen(task.id) }}
    />
  )
  // A busy chat lists its first few threads and the rest wait behind one row, so it doesn't push the others away.
  const quiet = (title: string, onClick: () => void, opens?: boolean) => (
    <Row
      height="nav"
      title={title}
      aria-expanded={opens}
      className="hover:bg-(--row-hover) [&_.row-title]:text-caption [&_.row-title]:text-muted-foreground"
      onClick={onClick}
    />
  )
  const rows = (
    <>
      {list.live.map(thread)}
      {list.liveHidden > 0
        ? quiet(t('Show {0} more', { 0: list.liveHidden }), () => setMore(true))
        : list.liveFolds && quiet(t('Show less'), () => setMore(false))}
      {/* While filtering, the done matches list with the rest, so the row that folds them has nothing to do. */}
      {list.doneCount > 0 &&
        !filtering &&
        quiet(t('{0} done', { 0: list.doneCount }), () => setDoneOpen(!list.doneOpen), list.doneOpen)}
      {list.done.map(thread)}
      {list.doneHidden > 0
        ? quiet(t('Show {0} more', { 0: list.doneHidden }), () => setMoreDone(true))
        : list.doneFolds && quiet(t('Show less'), () => setMoreDone(false))}
    </>
  )
  return (
    <div>
      {head(fold)}
      <div style={indent ? { marginLeft: indent } : undefined}>
        <Collapse open={open} id={threadsId} className={THREADS_UNDER_CLASS}>
          {host ? (
            <HostScope host={host} store={source.store}>
              {rows}
            </HostScope>
          ) : (
            rows
          )}
        </Collapse>
      </div>
    </div>
  )
}

/** The + on a folder's header, shown while the header is pointed at or focused. */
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

/**
 * The + on a host's header: New thread in one of the host's projects or none (the normal new-thread screen, no Ramu
 * turn), New topic, and Add project…, all on that host, so nothing has to be switched first.
 */
function HostNewMenu({
  hostId,
  hostName,
  projects,
  onNewTopic,
}: {
  hostId: string
  hostName: string
  /** The host's projects; none while it is away, so only No project is offered. */
  projects: Pick<Project, 'id' | 'name'>[]
  onNewTopic: () => void
}) {
  useLanguage()
  const { select } = useHostSelection()
  const addProject = useAddProject(hostId)
  const threads = newThreadItems({
    sources: [{ host: hostId, projects }],
    computers: [{ id: hostId, name: hostName, status: 'connected' }],
    noProjectHost: hostId,
    start: ({ host, projectId }) => select(host, { kind: 'new', projectId }),
  }).filter((entry) => !entry.separator)
  const items: MenuEntry[] = [
    { key: 'threads', heading: t('New thread') },
    ...threads,
    { key: 'separator', separator: true },
    { key: 'topic', label: t('New topic'), onSelect: onNewTopic },
    { key: 'project', label: t('Add project…'), disabled: addProject.busy, onSelect: () => void addProject.add() },
  ]
  return (
    <Menu
      standard
      label={hostName ? t('New on {0}', { 0: hostName }) : t('New…')}
      align="end"
      items={items}
      menuClassName="max-h-[60vh] overflow-auto"
      className={cn(
        ICON_BUTTON_CLASS,
        'opacity-0 group-hover/head:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100',
      )}
      icon={<Plus size={14} />}
    />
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
