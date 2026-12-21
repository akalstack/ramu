import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import { shortHostName } from '@ramu/shared/hostLabel'
import {
  isGroupNamed,
  projectGroupDetails,
  projectGroupOf,
  projectGroups,
  type ProjectGroup,
} from '@ramu/shared/projectGroups'
import { chatsLayout, chatsSection, groupRows, isUnwrittenChat, withTheirChats } from '@ramu/shared/chat/conversations'
import { showsThread } from '@ramu/shared/sections'
import { workGroup } from '@ramu/shared/workGroups'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import { Row } from '@/components/list-row'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { SearchField } from '@/components/search-field'
import { ChevronRight, ListFilter } from '@/icons'
import { ProjectFolderHead } from './ProjectFolderHead'
import { formatKeys } from '../commands'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { openThread } from './openThread'
import { CHAT_THREAD_PADDING, ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { ThreadSelectionScope } from '../sidebar/projects/ThreadSelectionBar'
import { useHandler } from '../lib/steadyProps'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { useComputers } from '../workspace/computers'
import { SidebarChats, useChatThreadsFolded, useInAppChatHosts } from './SidebarChats'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostScope, useWorkspace } from '../workspace/workspace'
import { useHostThreads, type HostThreads } from '../work/hostThreads'
import { ownHostId } from '../hosts'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import { ramuHosts } from './hostGroups'
import {
  autoOrder,
  CHAT_THREADS_SHOWN,
  chatsShown,
  chatThreadList,
  chatThreadsUnder,
  liveThreads,
  THREADS_SHOWN,
} from '@ramu/shared/chat/threadFold'
import { movedTo, placesByHost, type ThreadSort } from '@ramu/shared/chat/threadOrder'
import { useThreadSort } from './threadSort'
import { SortableItem, SortableList } from './SortableList'
import { notifyError } from '../chat/Notifications'
import { errorText, isOlderServiceError } from '../lib/errors'
import { invokerFor } from '../ipc'
import { startedSplit, type StartedCountPart } from '@ramu/shared/chat/startedThreads'
import { useFinishedUnopened } from './finishedThreads'
import { useProjectFolded } from './projectFolds'
import { projectStart } from './projectStart'
import { SidebarThreadsSection } from './SidebarThreadsSection'
import { setThreadFilters, useThreadFilters, type ThreadShow } from '../sidebar/threadFilters'
import { PendingThreadsSection, SendingThreadRow } from '../composer/WaitingThreads'
import { identityChoices, threadIdentity } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'

/** The app's thread row, drawn again only when its own props or the facts it reads from its store change. */
const SteadyTaskRow = memo(TaskRow)

const SHOW_LABELS: Record<ThreadShow, string> = {
  all: 'All threads',
  'needs-you': 'Needs you',
  running: 'Running',
}

/** One project as the sidebar lists it, with its copy on each shown host. */
type SidebarProjectGroup = ProjectGroup<{ host: string; project: Project }>

/** Whether a thread matches the sidebar's filter by its title, project or chat app; everything does while it is empty. */
const matches = (task: Task, projects: Project[], query: string) => {
  const words = query.trim().toLowerCase()
  if (!words) return true
  const project = projects.find((entry) => entry.id === task.projectId)?.name ?? ''
  return `${task.title} ${project} ${task.channel?.name ?? ''}`.toLowerCase().includes(words)
}

/**
 * The sidebar's two sections across every paired host, with no group per host. Chats: the person's chats in the app,
 * then each linked chat app's conversations under that app's name, each with the threads it started under it. Threads:
 * the project work no listed chat started, live work first and done ones behind one row. A thread is in one section
 * only. With several hosts each row names its host. The field filters both sections by title or project, and the
 * button beside it narrows to what needs the person or runs, or to one host.
 */
export function SidebarThreads({ onNewThread }: { onNewThread: () => void }) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = ramuHosts(computers, ownHostId())
  const many = showsHost(hosts.length)
  const [query, setQuery] = useState('')
  const { show, project, host: only, identity } = useThreadFilters()
  // A host that is no longer paired cannot narrow the list.
  const onlyHost = hosts.some((host) => host.id === only) ? only : null
  const sources = useHostThreads(onlyHost ? hosts.filter((host) => host.id === onlyHost) : hosts)
  // The field filters Chats too while a shown host keeps them, so it names both only then.
  const shownHosts = sources.map((source) => source.host)
  const inAppOn = useInAppChatHosts(shownHosts)
  const chatsOn = shownHosts.some((id) => inAppOn(id) === true)
  // This computer's projects come first, so a group carries the name and icon it has here.
  const projects = projectGroups(
    sources.flatMap((source) => source.projects.map((entry) => ({ host: source.host, project: entry }))),
  )
  const projectNames = [...new Set(projects.map((group) => group.name).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  )
  // A project no shown host has any more cannot narrow the list either. The name asked for may be another host's for a
  // project listed under its name here.
  const onlyGroup = project
    ? (projects.find((group) => group.name === project) ?? projects.find((group) => isGroupNamed(group, project)))
    : undefined
  const onlyProject = onlyGroup?.name ?? null
  const identities = useHostsIdentities(sources.map((source) => source.host))
  const identityNames = identityChoices(identities)
  // An identity no shown host has any more cannot narrow the list either.
  const onlyIdentity = identity && identityNames.includes(identity) ? identity : null
  const identityOf = (host: string, task: Task) =>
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
            label: onlyProject ?? t('All projects'),
            submenu: [
              {
                key: 'all-projects',
                label: t('All projects'),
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
    ...(identityNames.length
      ? [
          ...(projectNames.length > 1 ? [] : [{ key: 'identities-separator', separator: true as const }]),
          {
            key: 'identities',
            label: onlyIdentity ?? t('All identities'),
            submenu: [
              {
                key: 'all-identities',
                label: t('All identities'),
                selected: !onlyIdentity,
                onSelect: () => setThreadFilters({ identity: null }),
              },
              ...identityNames.map((name) => ({
                key: `identity:${name}`,
                label: name,
                selected: onlyIdentity === name,
                onSelect: () => setThreadFilters({ identity: name }),
              })),
            ],
          },
        ]
      : []),
    ...(many
      ? [
          ...(projectNames.length > 1 || identityNames.length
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
      <div className="flex items-center gap-1 pb-1.5">
        <SearchField
          value={query}
          onChange={setQuery}
          label={chatsOn ? t('Filter chats and threads') : t('Filter threads')}
          size="sm"
          className="min-w-0 flex-1"
        />
        <Menu
          standard
          label={
            filtered
              ? t('Filter: {0}', { 0: filterName(show, onlyProject, onlyHost, hosts, onlyIdentity) })
              : t('Filter')
          }
          align="end"
          items={items}
          className={cn(ICON_BUTTON_CLASS, 'size-7', filtered && 'text-primary')}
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
          projects={projects}
          project={onlyGroup ? project : null}
          identity={onlyIdentity}
          identityOf={identityOf}
          sort={sort}
          onNewThread={onNewThread}
          waiting={
            <>
              {/* Threads sent from New thread that their host is still making. */}
              {sources.map((source) => (
                <SendingThreadRow key={source.host} hostId={source.host} />
              ))}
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
  projects,
  project,
  identity,
  identityOf,
  sort,
  onNewThread,
  waiting,
}: {
  sources: HostThreads[]
  many: boolean
  query: string
  show: ThreadShow
  projects: SidebarProjectGroup[]
  /** The name the list is narrowed to, which may be any host's for a group's project. */
  project: string | null
  identity: string | null
  /** The identity a thread acts as on its host, by name; null where the host has one identity. */
  identityOf: (host: string, task: Task) => string | null
  sort: ThreadSort
  onNewThread: () => void
  /** Threads on their way to a host, which lead the Threads section. */
  waiting: ReactNode
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const selected = showsThread(ws.ui, !!ws.composing) ? ws.ui.activeTaskId : null
  const sourceOf = new Map<string, HostThreads>()
  const listed: Task[] = []
  for (const source of sources) for (const task of source.tasks) sourceOf.set(task.id, source)
  const groupOf = projectGroupOf(projects)
  // All hosts at once: a chat keeps the threads it started on another host.
  listed.push(
    ...withTheirChats(
      // Archived threads list nowhere here; the Archived page holds them.
      sources.flatMap((source) => source.tasks.filter((task) => !isArchivedThread(task))),
      (task) => {
        const source = sourceOf.get(task.id)!
        const group = project ? groupOf(source.host, task.projectId) : undefined
        return (
          matches(task, source.projects, query) &&
          (!project || (!!group && isGroupNamed(group, project))) &&
          (!identity || identityOf(source.host, task) === identity) &&
          (show === 'all' || workGroup(task, task.goalState) === show)
        )
      },
    ),
  )
  const hosts = sources.map((source) => source.host)
  const inAppOn = useInAppChatHosts(hosts)
  const chats = chatsSection(listed, (task) => sourceOf.get(task.id)!.host)
  const save = useSaveOrder(sourceOf)
  // A host with chats in the app off hides its chats there; they and the threads reporting to them list under Threads.
  const inChats = new Set(
    chatsLayout(chats.groups, hosts, inAppOn, host.id).groups.flatMap((group) =>
      groupRows(group).map((row) => row.task.id),
    ),
  )
  const rest = listed.filter((task) => !inChats.has(task.id) && !isUnwrittenChat(task))
  const openOn = (owner: string, taskId: string) => {
    if (owner === host.id) openThread(ws, taskId)
    else select(owner, { kind: 'task', taskId })
  }
  // One function for the life of the list, so the memoized rows below are not drawn again for a new one.
  const open = useHandler((task: Task) => {
    const owner = sourceOf.get(task.id)?.host
    if (owner) openOn(owner, task.id)
  })
  const quiet = show !== 'all' || !!query.trim() || !!project || !!identity
  // A narrowed list shows only part of each group, so nothing is dragged in it.
  const onReorder =
    sort === 'manual' && !quiet
      ? (full: Task[], from: string, to: string) => {
          const byId = new Map(full.map((task) => [task.id, task]))
          const ids = full.map((task) => task.id)
          save(movedTo(ids, from, to).map((id) => byId.get(id)!))
        }
      : undefined
  // The first time a list is sorted by hand it starts as it stood, rather than by age.
  const seeded = useRef(false)
  const unplaced = sort === 'manual' && !quiet && listed.length > 0 && listed.every((task) => task.position == null)
  useEffect(() => {
    if (!unplaced || seeded.current) return
    seeded.current = true
    save(autoOrder(chats.groups, rest))
  })
  const onScreen = selected && sourceOf.get(selected)?.host === host.id ? selected : null
  const unopened = useFinishedUnopened(
    listed.map((task) => ({ key: `${sourceOf.get(task.id)!.host}:${task.id}`, task })),
    onScreen && `${host.id}:${onScreen}`,
  )
  // A finished thread stays with the live work until it is opened: unread on its host, or seen finishing here.
  const fresh = useHandler((task: Task) => {
    const source = sourceOf.get(task.id)
    return !!source && (!!source.store?.unread.has(task.id) || unopened.has(`${source.host}:${task.id}`))
  })
  const props = {
    sourceOf,
    many,
    query,
    selected: onScreen,
    open,
    sort,
    onReorder,
    fresh,
  }
  return (
    <>
      <SidebarChats
        groups={chats.groups}
        hosts={hosts}
        // Narrowed to one host, its list starts new chats there.
        preferred={hosts.includes(host.id) ? host.id : (hosts[0] ?? host.id)}
        quiet={quiet}
        sort={sort}
        rows={(rows) => <ChatRows rows={rows} filtering={!!query.trim()} {...props} />}
      />
      <SidebarThreadsSection
        tasks={rest}
        quiet={quiet}
        newThreadLabel={`${t('New thread')} (${formatKeys('mod+n')})`}
        onNewThread={onNewThread}
      >
        {waiting}
        <ProjectThreads tasks={rest} sources={sources} projects={projects} {...props} />
      </SidebarThreadsSection>
    </>
  )
}

/**
 * Threads as the sidebar lists them: what needs the person leads, then what runs, then what is finished and not yet
 * done. Done threads wait behind one quiet "N done" row. Each row is the app's one thread row, acting through its own
 * host, with its menu, renaming and actions.
 */
/** The app's one thread row, acting through the thread's own host; `depth` sets it under the chat it reports to. */
function ThreadRow({
  task,
  depth = 0,
  summary,
  subthreads,
  inChats = false,
  underChat = false,
  namesProject,
  inProject,
  otherHost,
  sourceOf,
  many,
  selected,
  open,
}: {
  task: Task
  depth?: number
  /** A conversation's own row in the Chats section. */
  inChats?: boolean
  /** A thread listed under a chat there. */
  underChat?: boolean
  /** Under a chat whose threads span projects, so the row says which is its own. */
  namesProject?: boolean
  /** Under its project's group heading, which names the project for it. */
  inProject?: boolean
  /** Under a chat on another host than its own, so the row says which it runs on. */
  otherHost?: boolean
  summary?: StartedCountPart[]
  subthreads?: { count: number; open: boolean; onToggle: () => void; attention?: boolean }
  sourceOf: Map<string, HostThreads>
  many: boolean
  selected: string | null
  open: (task: Task) => void
}) {
  const source = sourceOf.get(task.id)
  // The row is drawn again only when what it shows changes: a refresh that leaves this thread as it was gives it the
  // same thread, icon and chat as before.
  const icon = source && threadProjectIcon(source.projects, task.projectId)
  const iconId = icon?.id
  const iconName = icon?.name
  const projectIcon = useMemo(
    () => (iconId === undefined || iconName === undefined ? undefined : { id: iconId, name: iconName }),
    [iconId, iconName],
  )
  const chosen = selected === task.id
  const chat = useMemo(() => ({ selected: chosen, open: () => open(task) }), [chosen, open, task])
  if (!source) return null
  return (
    <HostScope key={`${source.host}:${task.id}`} host={source.host} store={source.store}>
      <SteadyTaskRow
        task={task}
        depth={depth}
        // Every row reads in up to three lines, as on the phone: title, project and state, then what it is on.
        wide
        projectName={threadProjectName(source.projects, task.projectId)}
        projectIcon={projectIcon}
        // With several hosts each row says which one it is on, since the list no longer groups them.
        hideHost={!many}
        chat={chat}
        summary={summary}
        subthreads={subthreads}
        inChats={inChats}
        underChat={underChat}
        namesProject={namesProject}
        inProject={inProject}
        otherHost={otherHost}
      />
    </HostScope>
  )
}

/** How many threads a project lists before Show more. */
const PROJECT_THREADS_SHOWN = 5

/**
 * The Threads section as Codex-style groups: pinned threads first as plain rows, then each project as a folder row with
 * its threads one level in, capped, the rest behind Show more. A hand-sorted list stays one flat list, since a drag
 * places every thread against all the others.
 */
function ProjectThreads({
  tasks,
  sources,
  projects,
  ...props
}: ListProps & { tasks: Task[]; sources: HostThreads[]; projects: SidebarProjectGroup[] }) {
  useLanguage()
  const computers = useComputers()?.computers
  const { sourceOf, many, selected, open, onReorder } = props
  if (onReorder) return <ThreadRows tasks={tasks} {...props} />
  const live = tasks.filter((task) => task.status !== 'archived')
  const pinned = live.filter((task) => task.pinnedAt).sort((a, b) => b.pinnedAt! - a.pinnedAt!)
  const groupOf = projectGroupOf(projects)
  const folders = new Map<string, { project?: SidebarProjectGroup; tasks: Task[] }>()
  for (const task of live) {
    if (task.pinnedAt) continue
    const host = sourceOf.get(task.id)?.host ?? ''
    const project = groupOf(host, task.projectId)
    // Work outside any project is one group wherever it runs; a project its host no longer names stays on its own.
    const key = project?.key ?? (task.projectId === NO_PROJECT ? NO_PROJECT : `${host}\n${task.projectId}`)
    const folder = folders.get(key)
    if (folder) folder.tasks.push(task)
    else folders.set(key, { project, tasks: [task] })
  }
  const latest = (list: Task[]) => Math.max(...list.map((task) => task.lastActiveAt))
  // The project holding the most recent work leads.
  const ordered = [...folders.entries()].sort((a, b) => latest(b[1].tasks) - latest(a[1].tasks))
  const details = projectGroupDetails(
    ordered.flatMap(([, folder]) => folder.project ?? []),
    (host) => shortHostName(computers?.find((computer) => computer.id === host)?.name ?? host),
  )
  return (
    <>
      {pinned.length > 0 && (
        <div role="group" aria-label={t('Pinned')} className="flex flex-col gap-0.5 pb-1">
          <p className="m-0 px-2 pt-1 pb-0.5 text-caption text-muted-foreground">{t('Pinned')}</p>
          {pinned.map((task) => (
            <ThreadRow key={task.id} task={task} sourceOf={sourceOf} many={many} selected={selected} open={open} />
          ))}
        </div>
      )}
      {ordered.map(([key, folder]) => (
        <ProjectFolder
          key={key}
          folderKey={key}
          project={folder.project}
          detail={folder.project && details.get(key)}
          tasks={folder.tasks}
          sources={sources}
          {...props}
        />
      ))}
    </>
  )
}

/** One project on every host that has it: its folder row, which folds its threads away, and the threads under it. */
function ProjectFolder({
  folderKey,
  project,
  detail,
  tasks,
  sources,
  ...props
}: ListProps & {
  folderKey: string
  /** Absent for threads outside any project, or in one their host no longer names. */
  project?: SidebarProjectGroup
  detail?: string
  tasks: Task[]
  sources: HostThreads[]
}) {
  useLanguage()
  const computers = useComputers()?.computers
  const places = project
    ? project.members.map((member) => ({ host: member.host, projectId: member.project.id }))
    : [...new Set(tasks.map((task) => props.sourceOf.get(task.id)?.host ?? ''))].map((host) => ({
        host,
        projectId: tasks[0]!.projectId,
      }))
  const [folded, setFolded] = useProjectFolded(folderKey, places)
  const name = project?.name ?? t('No project')
  // The thread on screen keeps its project open, as a folded chat does.
  const holdsSelected = tasks.some((task) => task.id === props.selected)
  const shown = !folded || holdsSelected || !!props.query.trim()
  const { select } = useHostSelection()
  const onNewThread =
    project &&
    (() => {
      const start = projectStart(project.members, {
        own: ownHostId(),
        connected: (host) => computers?.find((computer) => computer.id === host)?.status === 'connected',
        latest: (member) =>
          Math.max(
            0,
            ...(sources.find((source) => source.host === member.host)?.tasks ?? [])
              .filter((task) => task.projectId === member.project.id)
              .map((task) => task.lastActiveAt),
          ),
      })
      if (start) select(start.host, { kind: 'new', projectId: start.project.id })
    })
  // The heading draws the icon the project has on its first host, this computer when it is there.
  const lead = project?.members[0]
  const leadSource = lead && sources.find((source) => source.host === lead.host)
  const head = (
    <ProjectFolderHead
      name={name}
      detail={detail}
      project={lead?.project}
      shown={shown}
      onToggle={() => setFolded(shown)}
      onNewThread={onNewThread}
    />
  )
  return (
    <div role="group" aria-label={detail ? `${name} · ${detail}` : name} className="flex flex-col gap-0.5">
      {leadSource ? (
        <HostScope host={leadSource.host} store={leadSource.store}>
          {head}
        </HostScope>
      ) : (
        head
      )}
      {shown && <ThreadRows tasks={tasks} shown={PROJECT_THREADS_SHOWN} depth={1} inProject {...props} />}
    </div>
  )
}

function ThreadRows({
  tasks,
  shown = THREADS_SHOWN,
  depth = 0,
  sourceOf,
  many,
  query,
  selected,
  open,
  sort,
  onReorder,
  fresh,
  inProject = false,
}: ListProps & { tasks: Task[]; shown?: number; depth?: number; inProject?: boolean }) {
  useLanguage()
  const [more, setMore] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [moreDone, setMoreDone] = useState(false)
  const filtering = !!query.trim()
  const list = chatThreadList(tasks, {
    filtering,
    selected,
    moreLive: more,
    doneOpen,
    moreDone,
    sort,
    shown,
    doneShown: shown < THREADS_SHOWN ? shown : undefined,
    fresh,
  })
  // Every row of a hand-sorted list is wrapped, so one that finishes keeps its place in the tree; done rows stay put.
  const thread = (task: Task, fixed = false) => {
    const row = (
      <ThreadRow
        key={task.id}
        task={task}
        depth={depth}
        inProject={inProject}
        sourceOf={sourceOf}
        many={many}
        selected={selected}
        open={open}
      />
    )
    return onReorder ? (
      <SortableItem key={task.id} id={task.id} title={task.title} disabled={fixed}>
        {row}
      </SortableItem>
    ) : (
      row
    )
  }
  // A busy list shows its first few threads and the rest wait behind one row.
  const quiet = (key: string, title: string, onClick: () => void, opens?: boolean) => (
    <QuietRow key={key} title={title} onClick={onClick} opens={opens} underChat={depth > 0} />
  )
  // One keyed list rather than one per section: a thread that finishes or starts again moves within it, so its row,
  // and a rename or delete dialog open from it, stay mounted instead of closing and reopening.
  const rows = [
    ...list.live.map((task) => thread(task)),
    list.liveHidden > 0
      ? quiet('live-more', t('Show {0} more', { 0: list.liveHidden }), () => setMore(true))
      : list.liveFolds && quiet('live-less', t('Show less'), () => setMore(false)),
    // While filtering, the done matches list with the rest, so the row that folds them has nothing to do.
    list.doneCount > 0 &&
      !filtering &&
      quiet('done', t('{0} done', { 0: list.doneCount }), () => setDoneOpen(!list.doneOpen), list.doneOpen),
    ...list.done.map((task) => thread(task, true)),
    list.doneHidden > 0
      ? quiet('done-more', t('Show {0} more', { 0: list.doneHidden }), () => setMoreDone(true))
      : list.doneFolds && quiet('done-less', t('Show less'), () => setMoreDone(false)),
  ].filter(Boolean)
  const body = <div className="flex flex-col gap-0.5 empty:hidden">{rows}</div>
  return onReorder ? (
    <SortableList
      ids={list.live.map((task) => task.id)}
      onMove={(from, to) => onReorder(liveThreads(tasks, sort, fresh), from, to)}
    >
      {body}
    </SortableList>
  ) : (
    body
  )
}

/** A quiet row in a thread list that shows more of it or folds part of it away, such as "Show 3 more" or "4 done". */
function QuietRow({
  title,
  onClick,
  opens,
  underChat = false,
}: {
  title: string
  onClick: () => void
  opens?: boolean
  underChat?: boolean
}) {
  return (
    <Row
      height="nav"
      title={
        opens === undefined ? (
          title
        ) : (
          <>
            {title}
            <ChevronRight
              size={12}
              aria-hidden="true"
              className={cn('ml-1 inline-block align-[-2px] transition-transform', opens && 'rotate-90')}
            />
          </>
        )
      }
      aria-expanded={opens}
      className="hover:bg-(--row-hover) [&_.row-title]:text-caption [&_.row-title]:text-muted-foreground"
      style={underChat ? { paddingLeft: `${CHAT_THREAD_PADDING}px` } : undefined}
      onClick={onClick}
    />
  )
}

type ListProps = {
  sourceOf: Map<string, HostThreads>
  many: boolean
  query: string
  selected: string | null
  open: (task: Task) => void
  sort: ThreadSort
  /** Set while the person can drag rows: the whole group as it shows, and which row was dropped on which. */
  onReorder?: (full: Task[], from: string, to: string) => void
  /** Whether a finished thread has not been opened since, so it still lists with the live work. */
  fresh: (task: Task) => boolean
}

/** Splits a Chats group's rows into each chat with the threads that report to it. */
const chatsOf = (rows: readonly { task: Task; depth: number }[]) => {
  const chats: { chat: Task; threads: Task[] }[] = []
  for (const { task, depth } of rows) {
    if (depth === 0) chats.push({ chat: task, threads: [] })
    else chats.at(-1)?.threads.push(task)
  }
  return chats
}

/**
 * A Chats group's rows: chats with work under way first, then the rest by recency, each chat with the threads that
 * report to it, folded as `ChatWithThreads` says. Older idle chats wait behind one Show more.
 */
function ChatRows({
  rows,
  filtering,
  ...props
}: ListProps & { rows: { task: Task; depth: number }[]; filtering: boolean }) {
  useLanguage()
  const [more, setMore] = useState(false)
  const { onReorder, sort, selected } = props
  const shown = chatsShown(rows, { sort, more, filtering, selected })
  const chats = chatsOf(shown.rows)
  const groups = chats.map(({ chat, threads }) => (
    <ChatWithThreads key={chat.id} chat={chat} threads={threads} filtering={filtering} {...props} />
  ))
  const fold =
    shown.hidden > 0 ? (
      <QuietRow title={t('Show {0} more', { 0: shown.hidden })} onClick={() => setMore(true)} />
    ) : (
      shown.folds && <QuietRow title={t('Show less')} onClick={() => setMore(false)} />
    )
  if (!onReorder)
    return (
      <>
        {groups}
        {fold}
      </>
    )
  // A drag places every chat of the group, those behind Show more included.
  const full = chatsOf(rows).map((entry) => entry.chat)
  return (
    <>
      <SortableList ids={chats.map((entry) => entry.chat.id)} onMove={(from, to) => onReorder(full, from, to)}>
        {chats.map(({ chat }, index) => (
          <SortableItem key={chat.id} id={chat.id} title={chat.title}>
            {groups[index]}
          </SortableItem>
        ))}
      </SortableList>
      {fold}
    </>
  )
}

/**
 * A chat and the threads reporting to it, one level in, and further in under the one that started them, as one-line
 * rows: the first few that need the person, work or wait, in that order, with the rest behind one "+N more" row, and
 * done ones (and finished ones already opened) behind one "N done" row. The chat's own line says how they stand, as
 * "4 working · 1 needs you". The chevron on the chat folds them away like a folder, remembered per chat, and they open
 * again by themselves when one of them starts needing the person or is opened. Right and Left on the chat's row open
 * and fold them, and Left on one of them goes back to the chat.
 */
function ChatWithThreads({
  chat,
  threads,
  filtering,
  ...props
}: ListProps & { chat: Task; threads: Task[]; filtering: boolean }) {
  useLanguage()
  const host = props.sourceOf.get(chat.id)?.host ?? ''
  const [folded, setFolded] = useChatThreadsFolded(host, chat.id)
  const [doneOpen, setDoneOpen] = useState(false)
  const [allOpen, setAllOpen] = useState(false)
  const { sort, onReorder, fresh } = props
  const under = chatThreadsUnder(threads, {
    folded,
    filtering,
    selected: props.selected,
    doneOpen,
    allOpen,
    sort,
    shown: CHAT_THREADS_SHOWN,
    fresh,
  })
  const needingIds = under.needing.join(',')
  // Opens by itself when a thread starts needing the person, not for one that already did when the list was drawn.
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    const ids = new Set(needingIds ? needingIds.split(',') : [])
    const before = seen.current
    seen.current = ids
    if (before && folded && [...ids].some((id) => !before.has(id))) setFolded(false)
  }, [needingIds, folded, setFolded])
  // Opening one of them shows them, so the thread on screen is in the list; folding them afterwards is the person's
  // choice and holds.
  const shownChild = threads.some((task) => task.id === props.selected) ? props.selected : null
  const shownBefore = useRef<string | null>(null)
  useEffect(() => {
    if (shownChild && shownChild !== shownBefore.current && folded) setFolded(false)
    shownBefore.current = shownChild
  }, [shownChild, folded, setFolded])
  const open = under.open
  const toggle = useHandler(() => setFolded(!folded))
  const subthreads = useMemo(
    () => (threads.length ? { count: under.count, open, onToggle: toggle, attention: under.attention } : undefined),
    [threads.length, under.count, open, toggle, under.attention],
  )
  // How its threads stand, "2 working · 6 waiting · 1 needs you": working is an agent actually running, waiting is a
  // thread in line for room, after another thread, in the line to land or held. Kept while the counts hold, so the
  // memoized row is not drawn again for an equal line.
  const { working, waiting, needsYou } = under.counts
  const summary = useMemo<StartedCountPart[]>(
    () => startedSplit({ working, waiting, needsYou }),
    [working, waiting, needsYou],
  )
  // The rows are focusable, so the arrows act on the one with focus, as in a tree.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!threads.length || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const row = event.target instanceof HTMLElement && event.target.matches('[data-task-row]') ? event.target : null
    if (!row) return
    const onChat = row.dataset.taskId === chat.id
    if (onChat && event.key === 'ArrowRight' && !open) setFolded(false)
    else if (onChat && event.key === 'ArrowLeft' && open && !filtering) setFolded(true)
    else if (!onChat && event.key === 'ArrowLeft')
      event.currentTarget.querySelector<HTMLElement>(`[data-task-row][data-task-id="${CSS.escape(chat.id)}"]`)?.focus()
    else return
    event.preventDefault()
  }
  const row = (entry: { task: Task; depth: number }) => (
    <ThreadRow
      key={entry.task.id}
      task={entry.task}
      depth={entry.depth}
      underChat
      namesProject={under.namesProject}
      otherHost={props.sourceOf.get(entry.task.id)?.host !== host}
      {...props}
    />
  )
  return (
    // Only keys bubbling up from its rows, which are buttons, act here.
    <div className="contents" onKeyDown={onKeyDown}>
      <ThreadRow
        task={chat}
        inChats
        summary={summary.length ? summary : undefined}
        subthreads={subthreads}
        {...props}
      />
      {open && (under.live.length > 0 || under.more || under.doneCount > 0) && (
        // A quiet 1px guide under the middle of the chat's mark, from its first thread to its last, says they belong to it.
        // It is drawn over the rows and never changes with hover or selection.
        // Space after them says where they end.
        <div className="chat-threads relative mb-1 flex flex-col gap-0.5">
          {onReorder ? (
            <SortableList
              ids={under.live.map((entry) => entry.task.id)}
              onMove={(from, to) => onReorder(liveThreads(threads, sort, fresh), from, to)}
            >
              {under.live.map((entry) => (
                <SortableItem key={entry.task.id} id={entry.task.id} title={entry.task.title}>
                  {row(entry)}
                </SortableItem>
              ))}
            </SortableList>
          ) : (
            under.live.map(row)
          )}
          {under.more && (
            <QuietRow
              underChat
              title={under.more.open ? t('Show less') : t('+{0} more', { 0: under.more.count })}
              opens={under.more.open}
              onClick={() => setAllOpen(!under.more?.open)}
            />
          )}
          {under.doneCount > 0 && !filtering && (
            <QuietRow
              underChat
              title={t('{0} done', { 0: under.doneCount })}
              opens={under.doneOpen}
              onClick={() => setDoneOpen(!under.doneOpen)}
            />
          )}
          {under.done.map(row)}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 bottom-0 left-4.5 w-px bg-(--line-2)"
          />
        </div>
      )}
    </div>
  )
}
