import { Fragment, memo, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { cn } from 'cn'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import { isDoneThread } from '@ramu/shared/doneThreads'
import { chatsLayout, chatsParts, chatsSection, groupRows, isUnwrittenChat } from '@ramu/shared/chat/conversations'
import { showsThread } from '@ramu/shared/sections'
import { workGroup } from '@ramu/shared/workGroups'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { LIST_FILTER_INPUT, SearchField } from '@/components/search-field'
import { ListFilter, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { openThread } from './openThread'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { ThreadSelectionScope } from '../sidebar/projects/ThreadSelectionBar'
import { CLEARS_FILTERS } from '../lib/clearFilters'
import { useHandler } from '../lib/steadyProps'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { useComputers } from '../workspace/computers'
import { moveToGroup, reorderGroups, setGroupedProjects } from './projectGroups'
import { SidebarChats, useInAppChatHosts } from './SidebarChats'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { useSendingThreads, useSendOnScreen } from '../workspace/startingThreads'
import { HostScope, useWorkspace } from '../workspace/workspace'
import { useHostThreads, type HostThreads } from '../work/hostThreads'
import { ownHostId } from '../hosts'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import { ramuHosts } from './hostGroups'
import {
  autoOrder,
  chatsInOrder,
  chatsShown,
  chatThreadList,
  liveThreads,
  THREADS_SHOWN,
} from '@ramu/shared/chat/threadFold'
import { movedTo, placesByHost, type ThreadSort } from '@ramu/shared/chat/threadOrder'
import { useThreadSort } from './threadSort'
import { RowGlide } from './RowGlide'
import { useFoldChoice } from '../lib/folds'
import { Arrived, useRevealOnArrival } from './folds'
import { MoreDoneLine, ThreadFoldLine } from './ThreadFoldLine'
import { startedAway, threadMatches, type DoneFilter } from '@ramu/shared/donePages'
import { useDoneList } from '../work/doneList'
import { draggedGroup, SortableItem, SortableList, SortableRows } from './SortableList'
import { notifyError } from '../chat/Notifications'
import { errorText, isOlderServiceError } from '../lib/errors'
import { invokerFor } from '../ipc'
import { threadBoard, threadBoardStatus, type ThreadBoardCount } from '@ramu/shared/chat/threadBoard'
import { SidebarThreadsSection } from './SidebarThreadsSection'
import { clearThreadFilters, setThreadFilters, useThreadFilters, type ThreadShow } from '../sidebar/threadFilters'
import { PendingThreadsSection, SendingRows } from '../composer/WaitingThreads'
import { chosenIdentity, identityChoices, threadIdentity, type IdentityChoice } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'
import { useGrowingRows } from '@/components/growing-rows'

/** The app's thread row, drawn again only when its own props or the facts it reads from its store change. */
const SteadyTaskRow = memo(TaskRow)

const SHOW_LABELS: Record<ThreadShow, string> = {
  all: 'All threads',
  'needs-you': 'Needs you',
  running: 'Running',
}

/** Whether a thread matches the sidebar's filter by its title, project or chat app; everything does while it is empty. */
const matches = (task: Task, projects: Project[], query: string) => {
  const project = projects.find((entry) => entry.id === task.projectId)?.name
  return threadMatches(task, project, query)
}

/**
 * The sidebar's two sections across every paired host, with no group per host. Chats: the person's chats in the app,
 * then each linked chat app's conversations under that app's name, one row each. Threads: the project work no listed
 * chat started, live work first and done ones behind the line at its end. The threads a chat started list beside that
 * chat (`ThreadsTab`); only a narrowed list shows them here, among the threads, so searching finds every one. With several hosts each row names its host. The field filters both sections by title or project, and the
 * button beside it narrows to what needs the person or runs, or to one host.
 */
export function SidebarThreads({ onNewThread, onNewChat }: { onNewThread: () => void; onNewChat?: () => void }) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = ramuHosts(computers, ownHostId())
  const many = showsHost(hosts.length)
  const [query, setQuery] = useState('')
  const { show, project, host: only, identity } = useThreadFilters()
  // A host that is no longer paired cannot narrow the list.
  const onlyHost = hosts.some((host) => host.id === only) ? only : null
  const everyHost = useHostThreads(hosts)
  const sources = onlyHost ? everyHost.filter((source) => source.host === onlyHost) : everyHost
  // Groups span hosts, so a change to one reaches its projects on hosts the list leaves out too.
  useEffect(() => setGroupedProjects(everyHost))
  // The field filters Chats too while a shown host keeps them, so it names both only then.
  const shownHosts = sources.map((source) => source.host)
  const inAppOn = useInAppChatHosts(shownHosts)
  const chatsOn = shownHosts.some((id) => inAppOn(id) === true)
  const projectNames = [
    ...new Set(sources.flatMap((source) => source.projects.map((entry) => entry.name)).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b))
  // A project no shown host has any more cannot narrow the list either.
  const onlyProject = project && projectNames.includes(project) ? project : null
  const identities = useHostsIdentities(sources.map((source) => source.host))
  const identityList = identityChoices(identities)
  // An identity no shown host has any more cannot narrow the list either.
  const onlyIdentity = chosenIdentity(identityList, identity)
  const identityOf = (host: string, task: Pick<Task, 'projectId'>) =>
    threadIdentity(identities[sources.findIndex((source) => source.host === host)] ?? null, task.projectId)
  const filtered = show !== 'all' || !!onlyHost || !!onlyProject || !!onlyIdentity
  // Known threads (a host's store, or its last known overview) list at once; only a host's very first read, with
  // nothing known yet, shows placeholder rows, and only once it has lasted.
  const load = useLoadState({
    hasData: sources.some((source) => source.tasks.length > 0),
    loading: sources.some(
      (source) => !source.store && hosts.find((host) => host.id === source.host)?.status === 'connected',
    ),
  })
  const [sort, setSort] = useThreadSort()
  const items: MenuEntry[] = [
    ...(['all', 'needs-you', 'running'] as const).map((key) => ({
      key,
      label: t(SHOW_LABELS[key]),
      selected: show === key,
      onSelect: () => setThreadFilters({ show: key }),
    })),
    ...(projectNames.length > 1
      ? [
          { key: 'projects-separator', separator: true as const },
          {
            key: 'projects',
            label: onlyProject ?? t('All repositories'),
            submenu: [
              {
                key: 'all-projects',
                label: t('All repositories'),
                selected: !onlyProject,
                onSelect: () => setThreadFilters({ project: null }),
              },
              ...projectNames.map((name) => ({
                key: `project:${name}`,
                label: name,
                selected: onlyProject === name,
                onSelect: () => setThreadFilters({ project: name }),
              })),
            ],
          },
        ]
      : []),
    ...(identityList.length
      ? [
          ...(projectNames.length > 1 ? [] : [{ key: 'identities-separator', separator: true as const }]),
          {
            key: 'identities',
            label: onlyIdentity?.label ?? t('All identities'),
            submenu: [
              {
                key: 'all-identities',
                label: t('All identities'),
                selected: !onlyIdentity,
                onSelect: () => setThreadFilters({ identity: null }),
              },
              ...identityList.map((choice) => ({
                key: `identity:${choice.key}`,
                label: choice.label,
                selected: onlyIdentity?.key === choice.key,
                onSelect: () => setThreadFilters({ identity: choice.key }),
              })),
            ],
          },
        ]
      : []),
    ...(many
      ? [
          ...(projectNames.length > 1 || identityList.length
            ? []
            : [{ key: 'hosts-separator', separator: true as const }]),
          {
            key: 'hosts',
            label: onlyHost ? (hosts.find((host) => host.id === onlyHost)?.name ?? '') : t('All hosts'),
            submenu: [
              {
                key: 'all-hosts',
                label: t('All hosts'),
                selected: !onlyHost,
                onSelect: () => setThreadFilters({ host: null }),
              },
              ...hosts.map((host) => ({
                key: host.id,
                label: hostTitle(host),
                selected: onlyHost === host.id,
                onSelect: () => setThreadFilters({ host: host.id }),
              })),
            ],
          },
        ]
      : []),
  ]
  items.push(
    { key: 'sort-separator', separator: true },
    { key: 'sort-auto', label: t('Sort automatically'), selected: sort === 'auto', onSelect: () => setSort('auto') },
    {
      key: 'sort-manual',
      label: t('Sort by dragging'),
      selected: sort === 'manual',
      onSelect: () => setSort('manual'),
    },
  )
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex items-center gap-1 pb-1">
        <SearchField
          value={query}
          onChange={setQuery}
          label={chatsOn ? t('Filter projects and threads') : t('Filter threads')}
          size="sm"
          className="min-w-0 flex-1"
          // As tall and round as the rows around it.
          inputClassName={cn(LIST_FILTER_INPUT, 'h-(--row-nav)! min-h-(--row-nav)! rounded-(--radius-row)!')}
        />
        {filtered && (
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-(--row-nav)! flex-none rounded-(--radius-row)! text-muted-foreground"
            aria-label={t('Clear filters')}
            title={t('Clear filters')}
            {...CLEARS_FILTERS}
            onClick={() => {
              setQuery('')
              clearThreadFilters()
            }}
          >
            <X size={14} aria-hidden="true" />
          </Button>
        )}
        <Menu
          standard
          label={
            filtered
              ? t('Filter: {0}', { 0: filterName(show, onlyProject, onlyHost, hosts, onlyIdentity?.label ?? null) })
              : t('Filter')
          }
          align="end"
          items={items}
          className={cn(ICON_BUTTON_CLASS, 'size-(--row-nav) rounded-(--radius-row)', filtered && 'text-primary')}
          icon={<ListFilter size={15} />}
        />
      </div>
      {load.state === 'first-load' && <LoadingLine label={t('Loading threads…')} />}
      <ThreadSelectionScope>
        <ThreadList
          sources={sources}
          many={many}
          query={query}
          show={show}
          project={onlyProject}
          identity={onlyIdentity}
          identityOf={identityOf}
          sort={sort}
          onOwnOrder={() => setSort('manual')}
          onNewThread={onNewThread}
          onNewChat={onNewChat}
          waiting={
            <>
              {/* Threads started here while a host was away; each starts there once it is back. */}
              {sources.map((source) => (
                <PendingThreadsSection key={source.host} hostId={source.host} />
              ))}
            </>
          }
        />
      </ThreadSelectionScope>
    </div>
  )
}

/**
 * Saves a dragged order: each host is told its own threads' places in the list as shown, and the rows move at once. A
 * refusal puts them back and says why.
 */
function useSaveOrder(sourceOf: Map<string, HostThreads>) {
  return (ordered: Task[]) => {
    const hosts = placesByHost(
      ordered,
      (task) => sourceOf.get(task.id)!.host,
      (task) => task.id,
    )
    for (const [host, places] of hosts) {
      const store = sourceOf.get(places[0]![0])?.store
      if (!store) continue
      let saved: Promise<unknown> | undefined
      const call = () => (saved ??= invokerFor(host)('tasks.reorder', places))
      void Promise.all(places.map(([id, position]) => store.changeThread(id, { position }, call))).catch(
        (reason: unknown) =>
          notifyError(
            isOlderServiceError(reason) ? t('Update Ramu on that computer to sort by dragging.') : errorText(reason),
            t('Sort by dragging'),
          ),
      )
    }
  }
}

/** What the filter button says it narrows to, for its label. */
function filterName(
  show: ThreadShow,
  project: string | null,
  host: string | null,
  hosts: Computer[],
  identity: string | null,
) {
  const name = host ? hosts.find((entry) => entry.id === host)?.name : undefined
  return [show === 'all' ? '' : t(SHOW_LABELS[show]), project ?? '', identity ?? '', name ?? '']
    .filter(Boolean)
    .join(' · ')
}

/** A host's name, and that it is offline when it is. */
const hostTitle = (host: Computer) => (host.status === 'offline' ? t('{0} · offline', { 0: host.name }) : host.name)

/** The Chats section, then every shown host's other threads under Threads. */
function ThreadList({
  sources,
  many,
  query,
  show,
  project,
  identity,
  identityOf,
  sort,
  onOwnOrder,
  onNewThread,
  onNewChat,
  waiting,
}: {
  sources: HostThreads[]
  many: boolean
  query: string
  show: ThreadShow
  project: string | null
  identity: IdentityChoice | null
  /** The id of the identity a thread acts as on its host; null while that is not known. */
  identityOf: (host: string, task: Pick<Task, 'projectId'>) => string | null
  sort: ThreadSort
  /** Switches the lists to the person's own order, which their first drag asks for. */
  onOwnOrder: () => void
  onNewThread: () => void
  onNewChat?: () => void
  /** Threads on their way to a host, which lead the Threads section. */
  waiting: ReactNode
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const selected = showsThread(ws.ui, !!ws.composing) ? ws.ui.activeTaskId : null
  const sourceOf = new Map<string, HostThreads>()
  for (const source of sources) for (const task of source.tasks) sourceOf.set(task.id, source)
  const quiet = show !== 'all' || !!query.trim() || !!project || !!identity
  // Archived threads list nowhere here; the Archived page holds them.
  // One that is still starting keeps the row it was sent with, whichever comes first: the host's list or its answer.
  const sends = useSendingThreads().filter(
    (send) => sources.some((source) => source.host === send.hostId) && !(send.done && sourceOf.has(send.taskId!)),
  )
  const projectSends = sends.filter((send) => send.kind === 'project')
  const sentOnScreen = useSendOnScreen()
  const starting = new Set(sends.map((send) => send.taskId))
  const every = sources.flatMap((source) =>
    source.tasks.filter((task) => !isArchivedThread(task) && !starting.has(task.id)),
  )
  const listed = quiet
    ? every.filter((task) => {
        const source = sourceOf.get(task.id)!
        return (
          matches(task, source.projects, query) &&
          (!project || source.projects.find((entry) => entry.id === task.projectId)?.name === project) &&
          (!identity || identity.ids.includes(identityOf(source.host, task) ?? '')) &&
          (show === 'all' || workGroup(task, task.goalState) === show)
        )
      })
    : every
  const hosts = sources.map((source) => source.host)
  const inAppOn = useInAppChatHosts(hosts)
  const chats = chatsSection(listed, (task) => sourceOf.get(task.id)!.host)
  const save = useSaveOrder(sourceOf)
  // How each chat's threads stand, which its row says whatever the list is narrowed to.
  const allChats = quiet ? chatsSection(every, (task) => sourceOf.get(task.id)!.host) : chats
  const work = Object.assign({}, ...allChats.groups.map((group) => group.work)) as Record<string, Task[]>
  // A chat's threads list beside the chat, not here; a narrowed list shows the ones it matches among the threads. A
  // host with chats in the app off hides its chats, so they and their threads list under Threads.
  const inChats = new Set(
    chatsLayout(chats.groups, hosts, inAppOn, host.id).groups.flatMap((group) =>
      (quiet ? group.tasks : groupRows(group).map((row) => row.task)).map((task) => task.id),
    ),
  )
  const rest = listed.filter((task) => !inChats.has(task.id) && !isUnwrittenChat(task))
  // The same threads as `rest`, for each host to page its own done ones.
  const doneFilter = (id: string): DoneFilter => {
    const named = sources
      .find((source) => source.host === id)
      ?.projects.filter((entry) => !project || entry.name === project)
    const inIdentity = (projectId: string) => !identity || identity.ids.includes(identityOf(id, { projectId }) ?? '')
    return {
      list: quiet ? 'all' : 'threads',
      ...(quiet ? {} : { roots: startedAway(chats.groups) }),
      ...(inAppOn(id) === false ? { inAppChats: false } : {}),
      ...(project || identity
        ? {
            projects: [...(named ?? []).map((entry) => entry.id), ...(project ? [] : [NO_PROJECT])].filter(inIdentity),
          }
        : {}),
      ...(query.trim() ? { query: query.trim().slice(0, 200) } : {}),
    }
  }
  const openOn = (owner: string, taskId: string) => {
    if (owner === host.id) openThread(ws, taskId)
    else select(owner, { kind: 'task', taskId })
  }
  // One function for the life of the list, so the memoized rows below are not drawn again for a new one.
  const open = useHandler((task: Task) => {
    const owner = sourceOf.get(task.id)?.host
    if (owner) openOn(owner, task.id)
  })
  const chatsOnly = chats.groups.map((group) => ({ ...group, work: {} }))
  // The first time a list is sorted by hand it starts as it stood, rather than by age.
  const seeded = useRef(false)
  // A narrowed list shows only part of each group, so nothing is dragged in it.
  const onReorder = quiet
    ? undefined
    : (full: Task[], from: string, to: string) => {
        const byId = new Map(full.map((task) => [task.id, task]))
        const moved = movedTo([...byId.keys()], from, to).map((id) => byId.get(id)!)
        if (sort === 'manual') return save(moved)
        // A drag while Ramu sorts asks for one's own order: every other row keeps the place it shows at.
        seeded.current = true
        const next = moved.values()
        save(autoOrder(chatsOnly, rest).map((task) => (byId.has(task.id) ? next.next().value! : task)))
        onOwnOrder()
      }
  /** A project dropped in another group, or out of its own, or a group dropped on another's place. */
  const onDrop = quiet
    ? undefined
    : (from: string, to: string) => {
        const { own, groups } = chatsParts(chats.groups, sort)
        const groupOf = (id: string) =>
          draggedGroup(id) ?? groups.find((part) => part.rows.some((row) => row.task.id === id))?.group.id ?? null
        const moved = draggedGroup(from)
        const target = groupOf(to)
        if (moved !== null) {
          if (target !== null) reorderGroups(moved, target)
          return
        }
        if (target === groupOf(from)) {
          // On its own heading it already is where it was dropped.
          if (draggedGroup(to) !== null) return
          const rows = groups.find((part) => part.group.id === target)?.rows ?? own
          return onReorder?.(chatsInOrder(rows, sort), from, to)
        }
        // A pinned project stays on top of the list whatever its group, so a drag only moves it there.
        if (sourceOf.get(from)?.tasks.find((task) => task.id === from)?.pinnedAt) return
        moveToGroup(from, target)
        // In one's own order it also lands where it was dropped; otherwise Ramu places it.
        if (sort !== 'manual' || !sourceOf.has(to)) return
        const byId = new Map(autoOrder(chatsOnly, rest).map((task) => [task.id, task]))
        const listed = [own, ...groups.map((part) => part.rows)].flatMap((rows) =>
          chatsInOrder(rows, sort).map((task) => task.id),
        )
        save(movedTo(listed, from, to).map((id) => byId.get(id)!))
      }
  const unplaced = sort === 'manual' && !quiet && listed.length > 0 && listed.every((task) => task.position == null)
  useEffect(() => {
    if (!unplaced || seeded.current) return
    seeded.current = true
    save(autoOrder(chatsOnly, rest))
  })
  // A chat's thread that has the whole window has no row of its own, so its chat's shows where the person is.
  const threadsChat =
    selected && !quiet
      ? Object.entries(work).find(([, tasks]) => tasks.some((task) => task.id === selected))?.[0]
      : null
  const onScreen = selected && sourceOf.get(selected)?.host === host.id ? (threadsChat ?? selected) : null
  const props = {
    sourceOf,
    many,
    query,
    selected: onScreen,
    open,
    sort,
    onReorder,
  }
  // What the rows' places follow. While the list is filtered it stands for nothing, so typing never moves a row.
  const order = quiet
    ? ''
    : autoOrder(chatsOnly, rest)
        .map((task) => `${task.id}:${workGroup(task, task.goalState)}`)
        .join(' ')
  return (
    <RowGlide order={order}>
      <SidebarChats
        groups={chats.groups}
        hosts={hosts}
        onNewChat={onNewChat}
        quiet={quiet}
        sort={sort}
        selected={onScreen}
        onDrop={onDrop}
        starting={<SendingRows sends={projectSends} namesHost={many} />}
        startingShown={projectSends.some((send) => send.id === sentOnScreen) ? sentOnScreen : null}
        rows={(rows, part, shared) => (
          <ChatRows part={part} rows={rows} shared={shared} work={work} filtering={!!query.trim()} {...props} />
        )}
      />
      <SidebarThreadsSection
        tasks={rest}
        selected={onScreen}
        quiet={quiet}
        newThreadLabel={`${t('New thread')} (${formatKeys('mod+n')})`}
        onNewThread={onNewThread}
      >
        <SendingRows sends={sends.filter((send) => send.kind === 'thread')} namesHost={many} />
        {waiting}
        <ThreadRows
          tasks={rest}
          sources={sources}
          doneKey={show === 'all' ? JSON.stringify([quiet, project, identity?.key, query.trim()]) : null}
          doneFilter={doneFilter}
          {...props}
        />
      </SidebarThreadsSection>
    </RowGlide>
  )
}

/**
 * Threads as the sidebar lists them: what needs the person leads, then what runs, then what is finished and not yet
 * done. The rest and the done ones wait behind one slim line. Each row is the app's one thread row, acting through its own
 * host, with its menu, renaming and actions.
 */
/**
 * The app's one thread row, acting through the thread's own host. Drawn again only when what it shows changes: a refresh
 * that leaves this thread as it was gives it the same thread, projects and chat as before.
 */
const ThreadRow = memo(function ThreadRow({
  task,
  host,
  projectName,
  iconId,
  iconName,
  summary,
  inChats = false,
  many,
  chosen,
  open,
}: {
  task: Task
  host: string
  /** Its project as words: the list of projects is a new one after every refresh. */
  projectName: ReturnType<typeof threadProjectName>
  iconId: string | undefined
  iconName: string | undefined
  /** A conversation's own row in the Chats section. */
  inChats?: boolean
  /** How the threads a chat started stand. */
  summary?: ThreadBoardCount[]
  many: boolean
  chosen: boolean
  open: (task: Task) => void
}) {
  const projectIcon = useMemo(
    () => (iconId === undefined || iconName === undefined ? undefined : { id: iconId, name: iconName }),
    [iconId, iconName],
  )
  const chat = useMemo(() => ({ selected: chosen, open: () => open(task) }), [chosen, open, task])
  return (
    <HostScope host={host}>
      {chosen && <Arrived taskId={task.id} />}
      <SteadyTaskRow
        task={task}
        // Every row reads in up to three lines, as on the phone: title, project and state, then what it is on.
        wide
        projectName={projectName}
        projectIcon={projectIcon}
        // With several hosts each row says which one it is on, since the list no longer groups them.
        hideHost={!many}
        chat={chat}
        summary={summary}
        inChats={inChats}
      />
    </HostScope>
  )
})

type RowProps = ComponentProps<typeof ThreadRow>

/** The thread row in its place in the list, which can be dragged. Drawn again only when its thread changes, as the row is. */
const DraggableRow = memo(function DraggableRow({
  fixed,
  byKeyboard,
  counts,
  ...row
}: Omit<RowProps, 'summary' | 'inChats'> & {
  fixed: boolean
  byKeyboard: boolean
  /** A chat's row: how its threads stand, written out, so it is the same while the counts hold. */
  counts?: string
}) {
  const summary = useMemo(() => (counts ? (JSON.parse(counts) as ThreadBoardCount[]) : []), [counts])
  return (
    <SortableItem id={row.task.id} title={row.task.title} disabled={fixed} byKeyboard={byKeyboard}>
      <ThreadRow {...row} inChats={counts !== undefined} summary={summary.length ? summary : undefined} />
    </SortableItem>
  )
})

/** The row of one listed thread, given only what it needs of its host. */
function draggableRow(
  task: Task,
  { sourceOf, many, selected, open, sort, onReorder }: ListProps,
  { fixed = false, counts }: { fixed?: boolean; counts?: string } = {},
) {
  const source = sourceOf.get(task.id)
  if (!source) return null
  const icon = threadProjectIcon(source.projects, task.projectId)
  return (
    <DraggableRow
      key={task.id}
      task={task}
      host={source.host}
      projectName={threadProjectName(source.projects, task.projectId)}
      iconId={icon?.id}
      iconName={icon?.name}
      many={many}
      chosen={selected === task.id}
      open={open}
      fixed={fixed || !onReorder}
      byKeyboard={sort === 'manual'}
      counts={counts}
    />
  )
}

function ThreadRows({
  tasks,
  sources,
  sourceOf,
  many,
  query,
  selected,
  open,
  sort,
  onReorder,
  doneKey,
  doneFilter,
}: ListProps & {
  tasks: Task[]
  sources: readonly HostThreads[]
  /** What the list is narrowed to, for its done threads; null when it is narrowed to what no done thread is. */
  doneKey: string | null
  doneFilter: (host: string) => DoneFilter
}) {
  useLanguage()
  const [more, setMore] = useFoldChoice('threads-more')
  const [doneOpen, setDoneOpen] = useFoldChoice('threads-done')
  const filtering = !!query.trim()
  const older = useDoneList({
    key: doneKey ?? '',
    hosts: sources.map((source) => source.host),
    stores: sources.map((source) => source.store),
    threads: tasks.flatMap((task) => (isDoneThread(task) ? [{ host: sourceOf.get(task.id)!.host, task }] : [])),
    choice: filtering ? true : doneOpen,
    filterOf: doneFilter,
    typing: filtering,
    paged: doneKey !== null,
  })
  const list = chatThreadList(tasks, {
    filtering,
    selected,
    moreLive: more,
    doneOpen,
    done: { ...older.part, rows: older.part.rows.map((thread) => thread.task) },
    sort,
    shown: THREADS_SHOWN,
  })
  useRevealOnArrival(selected, !!list.fold?.more?.current, () => setMore(true))
  useRevealOnArrival(selected, !!list.fold?.done?.current, () => setDoneOpen(true))
  const live = useGrowingRows(
    list.live,
    list.live.findIndex((task) => task.id === selected),
  )
  // Every row is wrapped, so one that finishes, or a list being filtered, keeps its place in the tree; done rows stay put.
  const thread = (task: Task, fixed = false) =>
    draggableRow(task, { sourceOf, many, query, selected, open, sort, onReorder }, { fixed })
  // One keyed list rather than one per section: a thread that finishes or starts again moves within it, so its row,
  // and a rename or delete dialog open from it, stay mounted instead of closing and reopening.
  const rows = [
    ...live.shown.map((task) => thread(task)),
    <Fragment key="end">{live.end}</Fragment>,
    <ThreadFoldLine
      key="fold"
      fold={list.fold}
      place="threads"
      onMore={() => setMore(!more)}
      onDone={() => setDoneOpen(!doneOpen)}
    />,
    ...list.done.map((task) => thread(task, true)),
    <MoreDoneLine key="more-done" next={list.doneLine} missing={older.missing} onMore={older.more} />,
  ]
  return (
    <SortableList
      ids={live.shown.map((task) => task.id)}
      onMove={(from, to) => onReorder?.(liveThreads(tasks, sort), from, to)}
    >
      <div className="flex flex-col gap-0.5 empty:hidden">{rows}</div>
    </SortableList>
  )
}

type ListProps = {
  sourceOf: Map<string, HostThreads>
  many: boolean
  query: string
  selected: string | null
  open: (task: Task) => void
  sort: ThreadSort
  /** Set while the person can drag rows, which a filtered list does not allow: the whole group as it shows, and which row was dropped on which. */
  onReorder?: (full: Task[], from: string, to: string) => void
}

/** The chats among a Chats group's rows, which hold each chat's threads after it. */
const chatsOf = (rows: readonly { task: Task; depth: number }[]) =>
  rows.flatMap(({ task, depth }) => (depth === 0 ? [task] : []))

/**
 * A Chats group's rows: chats with work under way first, then the rest by recency, one row each with how its threads
 * stand ("2 working · 1 needs you"); the threads themselves list beside the chat. Older idle chats wait behind one slim
 * line.
 */
function ChatRows({
  part,
  rows,
  shared,
  work,
  filtering,
  ...props
}: ListProps & {
  /** Which list of chats: 'own' for those in the app, `group:<id>` for a group of them, else the chat app group's key. */
  part: string
  /** Its rows can be dragged to another list, so the section holds the drag area around them. */
  shared: boolean
  /** Each chat with the threads it started, which say whether its work is under way. */
  rows: { task: Task; depth: number }[]
  /** Every chat's threads, by the chat's id. */
  work: Record<string, Task[]>
  filtering: boolean
}) {
  useLanguage()
  const [more, setMore] = useFoldChoice(`chats-more:${part}`)
  const { onReorder, sort, selected } = props
  const shown = chatsShown(rows, { sort, more, filtering, selected })
  useRevealOnArrival(selected, !!shown.fold?.more?.current, () => setMore(true))
  const chats = chatsOf(shown.rows)
  const ids = chats.map((chat) => chat.id)
  const items = chats.map((chat) =>
    draggableRow(chat, props, { counts: JSON.stringify(threadBoardStatus(threadBoard(work[chat.id] ?? []))) }),
  )
  const fold = <ThreadFoldLine fold={shown.fold} place="chats" onMore={() => setMore(!more)} />
  return (
    <>
      {shared ? (
        <SortableRows ids={ids}>{items}</SortableRows>
      ) : (
        // A drag places every chat of the group, those held back included.
        <SortableList ids={ids} onMove={(from, to) => onReorder?.(chatsInOrder(rows, sort), from, to)}>
          {items}
        </SortableList>
      )}
      {fold}
    </>
  )
}
