import { createContext, useContext, useEffect, useState, type HTMLAttributes, type ReactNode } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { cn } from 'cn'
import { useQuery } from '@tanstack/react-query'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { showsThread } from '@ramu/shared/sections'
import { BrandIcon } from '@/components/brand-icon'
import { Row } from '@/components/list-row'
import { SearchField } from '@/components/search-field'
import { MessagesSquare, Monitor, Plus } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { ListGroup } from './SectionLayout'
import { openThread } from './openThread'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostScope, useWorkspace, type WorkspaceApi } from '../workspace/workspace'
import { useHostThreads } from '../work/hostThreads'
import { newThreadItems } from '../work/newThreadItems'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { useAddProject } from '../workspace/addProject'
import { ownHostId } from '../hosts'
import { deviceStorage } from '../deviceStorage'
import { moveHost, ramuHosts } from './hostGroups'
import { chatThreadList } from './threadFold'

/** Each linked channel's app on a host, so the threads of a chat app conversation show that app's mark. */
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
 * The sidebar's threads as one list, every paired host in a fixed order (this host first). Each host lists its threads,
 * live work first and done ones behind one row, then the threads of each linked chat app under that app's name. With
 * more than one host each host is a group of its own; with one, the group is just Threads. The filter on top narrows the
 * list to the threads that match.
 */
export function SidebarThreads() {
  useLanguage()
  const host = useHost()
  const own = ownHostId()
  const [order, setOrder] = useHostOrder()
  const hosts = ramuHosts(useComputers()?.computers ?? [], own, order)
  const many = hosts.length > 1
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const ids = hosts.map((entry) => entry.id)
  const [query, setQuery] = useState('')
  const shown = (name: string) => (
    <ShownHostThreads key={host.id} title={many ? name : t('Threads')} many={many} query={query} />
  )
  return (
    <div className="flex flex-col gap-0.5" aria-label={t('Threads')} role="group">
      <div className="pb-1.5">
        <SearchField value={query} onChange={setQuery} label={t('Filter threads')} size="sm" />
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
                {entry.id === host.id ? shown(entry.name) : <OtherHostThreads host={entry} query={query} />}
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

/** Whether a thread matches the sidebar's filter by its title, project or chat app; everything does while it is empty. */
const matches = (task: Task, projects: Project[], query: string) => {
  const words = query.trim().toLowerCase()
  if (!words) return true
  const project = projects.find((entry) => entry.id === task.projectId)?.name ?? ''
  return `${task.title} ${project} ${task.channel?.name ?? ''}`.toLowerCase().includes(words)
}

/** A host's group title: its name, and that it is offline when it is. */
const hostTitle = (host: Computer) => (host.status === 'offline' ? t('{0} · offline', { 0: host.name }) : host.name)

/** The host on screen's threads, acting through its own store. */
function ShownHostThreads({ title, many, query }: { title: string; many: boolean; query: string }) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const handle = useContext(HostHandle)
  const hostName = useComputers()?.computers.find((entry) => entry.id === host.id)?.name ?? ''
  const { viewOnly } = useHostWriteAccess()
  const selected = showsThread(ws.ui, !!ws.composing) ? ws.ui.activeTaskId : null
  return (
    <ListGroup
      id={`threads:${host.id}`}
      sticky
      handle={handle}
      title={title}
      icon={many ? Monitor : undefined}
      actions={
        !viewOnly && (
          <HostNewMenu hostId={host.id} hostName={hostName} projects={host.status !== 'offline' ? ws.projects : []} />
        )
      }
    >
      <HostThreadList
        source={{ store: ws, tasks: ws.tasks, projects: ws.projects }}
        hostId={host.id}
        online={host.status !== 'offline'}
        query={query}
        selected={selected}
        onOpen={(taskId) => openThread(ws, taskId, { kind: 'threads' })}
      />
    </ListGroup>
  )
}

/** Another host's threads, from its store once loaded, else from its last known overview. Opening one brings that host on screen. */
function OtherHostThreads({ host, query }: { host: Computer; query: string }) {
  useLanguage()
  const { select } = useHostSelection()
  const handle = useContext(HostHandle)
  const source = useHostThreads([host])[0]!
  return (
    <ListGroup
      id={`threads:${host.id}`}
      sticky
      handle={handle}
      title={hostTitle(host)}
      icon={Monitor}
      actions={
        host.status === 'connected' && <HostNewMenu hostId={host.id} hostName={host.name} projects={source.projects} />
      }
    >
      <HostScope host={host.id} store={source.store}>
        <HostThreadList
          source={source}
          hostId={host.id}
          online={host.status !== 'offline'}
          query={query}
          selected={null}
          onOpen={(taskId) => select(host.id, { kind: 'task', taskId })}
        />
      </HostScope>
    </ListGroup>
  )
}

/** A host's threads: its own first, then each chat app's conversations under that app's name. */
function HostThreadList({
  source,
  hostId,
  online,
  query,
  selected,
  onOpen,
}: {
  source: { store: WorkspaceApi | null; tasks: Task[]; projects: Project[] }
  hostId: string
  online: boolean
  query: string
  /** The thread on screen, when it is this host's. */
  selected: string | null
  onOpen: (taskId: string) => void
}) {
  useLanguage()
  const listed = source.tasks.filter((task) => task.status !== 'archived' && matches(task, source.projects, query))
  const apps = new Map<string, { name: string; tasks: Task[] }>()
  for (const task of listed)
    if (task.projectId === NO_PROJECT && task.channel) {
      const app = apps.get(task.channel.id) ?? { name: task.channel.name, tasks: [] }
      app.tasks.push(task)
      apps.set(task.channel.id, app)
    }
  const kinds = useChannelKinds(hostId, online && apps.size > 0)
  const rest = listed.filter((task) => !(task.projectId === NO_PROJECT && task.channel))
  const props = { projects: source.projects, query, selected, onOpen }
  return (
    <>
      <ThreadRows tasks={rest} {...props} />
      {[...apps].map(([id, app]) => {
        const kind = kinds.get(id)
        return (
          <div key={id}>
            <div className="flex h-7 items-end gap-1.5 px-2 pb-1 text-[length:var(--font-caption)] text-muted-foreground">
              {kind ? <BrandIcon brand={kind} size={12} /> : <MessagesSquare size={12} aria-hidden />}
              <span className="truncate">{app.name}</span>
            </div>
            <ThreadRows tasks={app.tasks} {...props} />
          </div>
        )
      })}
    </>
  )
}

/**
 * Threads as the sidebar lists them: what needs the person leads, then what runs, then what is finished and not yet
 * done. Done threads wait behind one quiet "N done" row. Each row is the app's one thread row, with its menu, renaming
 * and actions.
 */
function ThreadRows({
  tasks,
  projects,
  query,
  selected,
  onOpen,
}: {
  tasks: Task[]
  projects: Project[]
  query: string
  selected: string | null
  onOpen: (taskId: string) => void
}) {
  useLanguage()
  const [more, setMore] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [moreDone, setMoreDone] = useState(false)
  const list = chatThreadList(tasks, { query, selected, moreLive: more, doneOpen, moreDone })
  const filtering = !!query.trim()
  const thread = (task: Task) => (
    <TaskRow
      key={task.id}
      task={task}
      projectName={task.projectId === NO_PROJECT ? undefined : threadProjectName(projects, task.projectId)}
      projectIcon={threadProjectIcon(projects, task.projectId)}
      hideHost
      chat={{ selected: selected === task.id, open: () => onOpen(task.id) }}
    />
  )
  // A busy list shows its first few threads and the rest wait behind one row.
  const quiet = (title: string, onClick: () => void, opens?: boolean) => (
    <Row
      height="nav"
      title={title}
      aria-expanded={opens}
      className="hover:bg-(--row-hover) [&_.row-title]:text-caption [&_.row-title]:text-muted-foreground"
      onClick={onClick}
    />
  )
  return (
    <div className="flex flex-col gap-0.5 empty:hidden">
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
    </div>
  )
}

/**
 * The + on a host's header: New thread in one of the host's projects or none, and Add project…, all on that host, so
 * nothing has to be switched first.
 */
function HostNewMenu({
  hostId,
  hostName,
  projects,
}: {
  hostId: string
  hostName: string
  /** The host's projects; none while it is away, so only No project is offered. */
  projects: Pick<Project, 'id' | 'name'>[]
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
