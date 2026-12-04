import { useIdentityView } from './identityView'
import { useEffect, useState } from 'react'
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { deviceStorage } from '../deviceStorage'
import { invokeOn } from '../ipc'
import { useSortableProject } from './projects/sortableProject'
import {
  Archive,
  CheckCheck,
  MessageCircle,
  Pin,
  ChevronRight,
  FolderOpen,
  FolderClosed,
  FolderPlus,
  Plus,
  type LucideIcon,
  Rocket,
  CircleCheck,
  SquarePen,
} from '@/icons'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { useComputers, statusText } from '../workspace/computers'
import { rememberHostRows, useHostOverviews } from '../workspace/hostOverview'
import { HostScope, useWorkspaceOf, useWorkspacesOf } from '../workspace/workspace'
import { useHostSelection } from '../workspace/HostSelection'
import { useAppSettings } from '../settings/AppSettings'
import { useAddProject } from '../workspace/addProject'
import { LOCAL_HOST } from '../hosts'
import { useFolderDrop } from './projects/dnd'
import { DropOverlay } from '@/components/drop-overlay'
import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { archivedThreads, openArchivedThreads } from './projects/threadLists'
import { t, useLanguage } from '../i18n'
import { FadeText } from '../FadeText'
import { ProjectsPanel } from './ProjectsPanel'
import { ThreadList, sectionRows, type ThreadListRow } from './projects/ThreadList'
import { TaskRow } from './projects/TaskRow'
import { DoneThreadList } from './projects/OlderDoneRow'
import { LiveAppDialog } from './projects/LiveAppDialog'
import { CiSetupDialog } from './projects/CiSetup'
import { useContextMenu, type MenuEntry } from '../Menu'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { SectionHead } from './projects/SectionHead'
import { Collapse } from './projects/Collapse'
import { ICON_BUTTON_CLASS, ROW_ACTIONS_CLASS, pinnedFirst, STICKY_PROJECT_CLASS } from './projects/constants'
import { ThreadSelectionScope } from './projects/ThreadSelectionBar'
import { mergedThreads, sidebarThreads, standaloneThreadPreview, threadProjectName } from './projects/threadLists'
import { useSharedSidebarSection, useSidebarExpansion } from './projects/sidebarExpansion'
import { EMBEDDED_THREAD_LIMIT, ShowMoreRow, ThreadPreviewList, useThreadPreview } from './projects/ThreadPreviewList'
import { hostRows } from './hostRows'
import { hostOrders, orderGroups, projectGroups, type SharedProject } from './projectsByHost'
import { ProjectGroup } from './projects/ProjectGroup'
import { hasOfflineCopy } from '../workspace/offlineCopy'
import { PendingThreadsSection } from '../composer/WaitingThreads'
import { canOpenOffline } from '../workspace/selectionRoute'

/** One host's rows: from its own store once loaded (live, no polling), else from its last known overview. */
function useHostGroupRows(id: string) {
  const store = useWorkspaceOf(id)
  const [overview] = useHostOverviews([id], () => !!store)
  useEffect(() => {
    if (store) rememberHostRows(id, { tasks: store.tasks, projects: store.projects })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [id, store?.tasks, store?.projects] by design; the values it reads beyond these are current as of that run
  }, [id, store?.tasks, store?.projects])
  return { store, ...hostRows({ store, overview }) }
}

/** Where Add project adds: the host on screen, or a connected one when that host is away. */
const addTarget = (computers: Computer[], activeHost: string) =>
  computers.find((computer) => computer.id === activeHost && computer.status === 'connected') ??
  computers.find((computer) => computer.status === 'connected')

/** Add project for one host, named in its label when the list shows more than one. */
function AddProjectButton({ host, name, disabled = false }: { host?: Computer; name?: boolean; disabled?: boolean }) {
  const addProject = useAddProject(host?.id)
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className={ICON_BUTTON_CLASS}
      aria-label={host && name ? `${t('Add project')} · ${host.name}` : t('Add project')}
      title={host && name ? t('Add project on {0}…', { 0: host.name }) : t('Add project…')}
      disabled={!host || disabled || addProject.busy}
      onClick={() => void addProject.add()}
    >
      <FolderPlus size={14} />
    </Button>
  )
}

/** The first project, with the same button and words as one host's own list. */
function FirstProject({ host }: { host?: Computer }) {
  const addProject = useAddProject(host?.id)
  return (
    <div className="p-[2px_8px_4px]">
      <p className="muted text-muted-foreground m-[4px_0_8px] text-control leading-[1.5]">
        {t('Choose a repository or a folder containing repositories.')}
      </p>
      <Button
        variant="secondary"
        className="w-full min-h-[30px] justify-start rounded-(--radius-s) bg-fill text-foreground hover:bg-fill-hover"
        disabled={!host || addProject.busy}
        onClick={() => void addProject.add()}
      >
        <FolderPlus size={14} /> {t(' Add project…')}
      </Button>
    </div>
  )
}

/** One host filter and one consistent tree, with the host on screen retaining its project management controls. */
export function HostProjects() {
  useLanguage()
  const state = useComputers()
  const { preferences } = useAppSettings()
  const { activeHost } = useHostSelection()
  const sources = useHostThreads(state?.computers ?? [])
  // Relative labels keep aging even when no provider event re-renders the list.
  const [, setTimeTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTimeTick((tick) => tick + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  // A folder dropped from this computer's files is on this computer, so it becomes a project here, whichever host is
  // on screen; Add project picks a folder on any host.
  const local = state?.computers.find((computer) => computer.id === LOCAL_HOST && computer.status === 'connected')
  const folders = useFolderDrop(useAddProject(LOCAL_HOST))
  if (!state) return <ProjectsPanel />
  const scoped = state.computers.find((computer) => computer.id === state.scope)
  // One host, or the filter on one: that host's own list, with everything it can do.
  if (state.computers.length < 2 || scoped) {
    const computer = scoped ?? state.computers[0]
    if (!computer || computer.id === activeHost) return <ProjectsPanel />
    return <OtherHostProjects computer={computer} />
  }
  // Every host: one list by what the work is, never by where it runs. A repository several hosts have is listed once,
  // and each thread names its host on its own row, so no host needs a section of its own.
  return (
    <div
      className="relative flex min-h-full flex-col gap-2 px-2 pb-4 pt-1 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-2"
      onDragOver={local ? folders.onDragOver : undefined}
      onDragLeave={folders.onDragLeave}
      onDrop={local ? folders.onDrop : undefined}
    >
      {folders.folderOver && <DropOverlay label={t('Drop to add as a project')} />}
      {/* Merged lists share one selection, since a thread on any host may be picked. */}
      <ThreadSelectionScope>
        {/* Threads started here while a host was away; each starts there once it is back. */}
        {state.computers.map((computer) => (
          <PendingThreadsSection key={computer.id} hostId={computer.id} />
        ))}
        {preferences.recentChatMode ? (
          <MergedRecent computers={state.computers} target={addTarget(state.computers, activeHost)} />
        ) : (
          <>
            <MergedSection
              computers={state.computers}
              id="pinned"
              title={t('Pinned')}
              icon={Pin}
              threads={(source) => source.active.filter((task) => task.pinnedAt)}
              order={pinnedFirst}
            />
            <ProjectsAcrossHosts
              groups={projectGroups(sources)}
              sources={sources}
              computers={state.computers}
              activeHost={activeHost}
            />
            <StandaloneAcrossHosts sources={sources} computers={state.computers} activeHost={activeHost} />
          </>
        )}
      </ThreadSelectionScope>
      <MergedDone computers={state.computers} />
      {/* The Archived view lists the host on screen, as in one host's own list. */}
      <ArchivedLink count={archivedThreads(sources.find((source) => source.host === activeHost)?.tasks ?? []).length} />
    </div>
  )
}

/** The foot of the thread lists, opening the Archived view. Absent while nothing is archived. */
function ArchivedLink({ count }: { count: number }) {
  if (!count) return null
  return (
    <div className="flex min-h-8 items-center px-2 pb-1 pt-3 text-caption font-medium text-muted-foreground">
      <SidebarDisclosureButton
        className="-ml-1 h-6 w-auto min-w-0 shrink gap-1.5 px-1 py-0 text-[length:var(--font-caption)]"
        aria-haspopup="dialog"
        onClick={openArchivedThreads}
      >
        <Archive size={13} className="flex-none" aria-hidden="true" />
        <span className="truncate">{t('Archived')}</span>
        <span className="tabular-nums font-normal">{count}</span>
      </SidebarDisclosureButton>
    </div>
  )
}

/** A host that is not on screen: its rows act on that host's store and open there through the selection. */
function OtherHostProjects({ computer }: { computer: Computer }) {
  const tree = useSidebarExpansion(computer.id)
  const identityView = useIdentityView(computer.id)
  const { select } = useHostSelection()
  const { preferences } = useAppSettings()
  const rows = useHostGroupRows(computer.id)
  const available = computer.status === 'connected'
  // Away, but kept here: its threads open from this device's copy, and new ones wait in the outbox.
  const openable = available || (canOpenOffline(computer.status) && hasOfflineCopy(computer.id))
  const all = rows.tasks
  const projects = rows.projects
  const { active, done } = sidebarThreads(all)
  const pinned = active.filter((task) => task.pinnedAt).sort(pinnedFirst)
  const loose = active.filter((task) => task.projectId === NO_PROJECT && !task.pinnedAt).sort(pinnedFirst)
  const loosePreview = useThreadPreview(computer.id, all, NO_PROJECT, Infinity)
  const projectsDomId = `host:${computer.id}:projects`
  const projectsOpen = tree.isExpanded('section:projects')
  const doneSection = useSharedSidebarSection('section:done')
  const section = (
    name: string,
    id: string,
    tasks: Task[],
    { hidePin = false, action, body }: { hidePin?: boolean; action?: React.ReactNode; body?: React.ReactNode } = {},
  ) => {
    if (!tasks.length) return null
    const key = `host:${computer.id}:${id}`
    const shared = name === 'Done'
    const open = shared ? doneSection.open : tree.isExpanded(id)
    return (
      <>
        <SectionHead
          title={t(name)}
          icon={name === 'Done' ? CheckCheck : name === 'Pinned' ? Pin : MessageCircle}
          count={name === 'Done' ? tasks.length + (rows.store?.doneRemaining ?? 0) : undefined}
          open={open}
          onToggle={() => (shared ? doneSection.setOpen(!open) : tree.setExpanded(id, !open))}
          controls={key}
        >
          {action}
        </SectionHead>
        <Collapse id={key} open={open} className="flex flex-col gap-0.5">
          {body ??
            (() => {
              const listRows = sectionRows([{ key: id, heading: null, items: tasks }], (task) => (
                <TaskRow
                  task={task}
                  hidePin={hidePin}
                  projectName={name === 'Threads' ? undefined : threadProjectName(projects, task.projectId)}
                />
              ))
              return shared && rows.store ? (
                <DoneThreadList rows={listRows} hosts={[rows.store]} />
              ) : (
                <ThreadList rows={listRows} />
              )
            })()}
        </Collapse>
      </>
    )
  }
  return (
    <HostScope host={computer.id} store={rows.store}>
      <div className="px-2">
        {!available && (
          <p role="status" className="px-2 py-1 text-caption text-muted-foreground">
            {statusText(computer.status)}
            {rows.known ? ` · ${t('Last known activity')}` : ''}
          </p>
        )}
        {rows.loading && available && (
          <p role="status" className="px-2 py-1 text-caption text-muted-foreground">
            {t('Loading…')}
          </p>
        )}
        {rows.failed ? (
          <p role="status" className="px-2 py-1 text-caption text-muted-foreground">
            {t('Some host activity could not be loaded.')}
          </p>
        ) : null}
        {/* Threads started here while this host was away; each starts there once it is back. */}
        <PendingThreadsSection hostId={computer.id} />
        {section('Pinned', 'section:pinned', pinned, { hidePin: true })}
        <SectionHead
          title={preferences.recentChatMode ? t('Recent threads') : t('Projects')}
          icon={preferences.recentChatMode ? MessageCircle : FolderClosed}
          open={projectsOpen}
          onToggle={() => tree.setExpanded('section:projects', !projectsOpen)}
          controls={projectsDomId}
        >
          {identityView.picker}
          <AddProjectButton host={computer} disabled={!available} />
        </SectionHead>
        <Collapse open={projectsOpen} id={projectsDomId}>
          {preferences.recentChatMode ? (
            <ThreadList
              rows={sectionRows(
                identityView.sections(
                  active.filter((task) => !task.pinnedAt).sort(pinnedFirst),
                  (task) => task.projectId,
                ),
                (task) => (
                  <TaskRow task={task} projectName={threadProjectName(projects, task.projectId)} />
                ),
              )}
            />
          ) : (
            identityView.arrange(
              projects,
              (project) => project.id,
              (project) => (
                <OtherHostProject
                  key={project.id}
                  host={computer.id}
                  project={project}
                  tasks={all}
                  available={available}
                  openable={openable}
                  limit={preferences.recentChats}
                />
              ),
            )
          )}
        </Collapse>
        {!preferences.recentChatMode &&
          section('Threads', 'section:chats', loose, {
            body: <ThreadPreviewList preview={loosePreview} />,
            action: (
              <Button
                variant="ghost"
                size="icon-xs"
                className={ICON_BUTTON_CLASS}
                disabled={!openable}
                aria-label={t('New thread without a project')}
                onClick={() => select(computer.id, { kind: 'new', projectId: NO_PROJECT })}
              >
                <Plus size={14} />
              </Button>
            ),
          })}
        {section('Done', 'section:done', done)}
        {rows.known && !rows.projects.length && !all.length && (
          <p className="px-2 py-1 text-caption text-muted-foreground">{t('No threads yet')}</p>
        )}
      </div>
    </HostScope>
  )
}

function OtherHostProject({
  sortId,
  host,
  project,
  tasks: all,
  available,
  openable,
  limit,
}: {
  /** Its place among every host's projects; without it the row stays where its host lists it. */
  sortId?: string
  host: string
  project: Project
  tasks: Task[]
  available: boolean
  openable: boolean
  limit: number
}) {
  const tree = useSidebarExpansion(host)
  const { select } = useHostSelection()
  const key = `project:${project.id}`
  const open = tree.isExpanded(key)
  const preview = useThreadPreview(host, all, project.id, limit)
  const openProject = () => select(host, { kind: 'project', projectId: project.id })
  // Shipping from this row needs no switch to that host: Live app and Set up CI run there, as on its own projects.
  const repos = useWorkspaceOf(host)?.repos[project.id] ?? []
  const { viewOnly, canWrite } = useHostWriteAccess()
  const [deploying, setDeploying] = useState(false)
  const [settingUpCi, setSettingUpCi] = useState(false)
  const items: MenuEntry[] = [
    {
      key: 'new',
      label: (
        <>
          <SquarePen size={14} /> {t(' New thread')}
        </>
      ),
      onSelect: () => select(host, { kind: 'new', projectId: project.id }),
    },
    ...(available && !viewOnly
      ? [
          {
            key: 'live-app',
            label: (
              <>
                <Rocket size={14} /> {t(' Live app…')}
              </>
            ),
            onSelect: () => {
              if (canWrite()) setDeploying(true)
            },
          },
          {
            key: 'ci',
            label: (
              <>
                <CircleCheck size={14} /> {t(' Set up CI…')}
              </>
            ),
            onSelect: () => {
              if (canWrite()) setSettingUpCi(true)
            },
          },
        ]
      : []),
  ]
  const contextMenu = useContextMenu(`${project.name} actions`, items)
  const sortable = useSortableProject(sortId ?? `host:${host}:${project.id}`, !sortId)
  return (
    <section
      ref={sortable.ref}
      style={sortable.style}
      className="project-group mb-0 [&:has(.task-list)]:mb-2.5 relative"
    >
      {contextMenu.menu}
      <div className={STICKY_PROJECT_CLASS}>
        <div
          {...sortable.listeners}
          role="button"
          tabIndex={openable ? 0 : -1}
          aria-disabled={!openable || undefined}
          aria-label={t('Open {0}', { '0': project.name })}
          title={project.root ?? project.name}
          className="project-row group/project flex min-h-[30px] items-center gap-2 rounded-(--radius-s) px-2 text-body leading-5 text-soft hover:bg-accent hover:text-foreground"
          onClick={() => {
            if (openable) {
              tree.setExpanded(key, true)
              openProject()
            }
          }}
          onContextMenu={contextMenu.onContextMenu}
          onKeyDown={(event) => {
            contextMenu.onKeyDown(event)
            if (event.key === 'Enter' && openable) openProject()
          }}
        >
          {open ? (
            <FolderOpen size={15} className="flex-none text-muted-foreground" />
          ) : (
            <FolderClosed size={15} className="flex-none text-muted-foreground" />
          )}
          <FadeText
            text={project.name}
            className="project-name font-medium min-w-0 flex-1 overflow-hidden whitespace-nowrap"
          />
          <span
            className={`${ROW_ACTIONS_CLASS} group-hover/project:opacity-100 group-focus-within/project:opacity-100`}
          >
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={t('Toggle {0}', { '0': project.name })}
              title={open ? t('Collapse') : t('Expand')}
              onClick={(event) => {
                event.stopPropagation()
                tree.setExpanded(key, !open)
              }}
            >
              <ChevronRight size={14} className={open ? 'rotate-90' : ''} />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              disabled={!openable}
              aria-label={t('New thread in {0}', { '0': project.name })}
              title={t('New thread')}
              onClick={(event) => {
                event.stopPropagation()
                select(host, { kind: 'new', projectId: project.id })
              }}
            >
              <Plus size={14} />
            </Button>
          </span>
        </div>
      </div>
      {open && <ThreadPreviewList nested preview={preview} />}
      {deploying && <LiveAppDialog project={project} repos={repos} onClose={() => setDeploying(false)} />}
      {settingUpCi && <CiSetupDialog project={project} repos={repos} onClose={() => setSettingUpCi(false)} />}
    </section>
  )
}

/** Every host's threads on equal terms: the same stores and rows whichever host is on screen. */
/** Every host's threads and projects: from its store once loaded, else from its last known overview. */
export function useHostThreads(computers: Computer[]) {
  const ids = computers.map((computer) => computer.id)
  const stores = useWorkspacesOf(ids)
  const overviews = useHostOverviews(ids, (id) => !!stores[ids.indexOf(id)])
  return computers.map((computer, index) => {
    const source = hostRows({ store: stores[index] ?? null, overview: overviews[index] })
    return {
      host: computer.id,
      store: stores[index] ?? null,
      projects: source.projects,
      tasks: source.tasks,
      ...sidebarThreads(source.tasks),
    }
  })
}

export type HostThreads = ReturnType<typeof useHostThreads>[number]

/** A thread from any host, acting through that host. */
export function MergedRow({ task, source }: { task: Task; source: HostThreads }) {
  return (
    <HostScope host={source.host} store={source.store}>
      <TaskRow task={task} projectName={threadProjectName(source.projects, task.projectId)} />
    </HostScope>
  )
}

const mergedListRow = ({ task, source }: { task: Task; source: HostThreads }): ThreadListRow => ({
  key: `${source.host}:${task.id}`,
  taskId: task.id,
  render: () => <MergedRow task={task} source={source} />,
})

/** Activity mode with every host selected: one list by recency, each row naming its project and host. */
function MergedRecent({ computers, target }: { computers: Computer[]; target?: Computer }) {
  const { open, setOpen } = useSharedSidebarSection('section:shared-projects')
  const rows = mergedThreads(useHostThreads(computers), (source) => source.active).sort(
    (a, b) => Number(!!b.task.pinnedAt) - Number(!!a.task.pinnedAt) || b.task.lastActiveAt - a.task.lastActiveAt,
  )
  return (
    <section className="min-w-0">
      {/* As in one host's own list: a heading, with Add project, over the threads by recency. */}
      <SectionHead
        title={t('Recent threads')}
        icon={MessageCircle}
        open={open}
        onToggle={() => setOpen(!open)}
        controls="all-hosts-recent"
      >
        <AddProjectButton host={target} name />
      </SectionHead>
      <Collapse open={open} id="all-hosts-recent">
        <ThreadList rows={rows.map(mergedListRow)} />
      </Collapse>
    </section>
  )
}

/** One collapsible list drawn from every host. Absent while it would be empty. */
function MergedSection({
  computers,
  id,
  title,
  icon,
  threads,
  order,
  paged = false,
}: {
  computers: Computer[]
  id: string
  title: string
  icon: LucideIcon
  threads: (source: HostThreads) => Task[]
  order: (a: Task, b: Task) => number
  /** Finished threads are paged: the count includes the ones not read yet, and a row reads the next page. */
  paged?: boolean
}) {
  const { open, setOpen } = useSharedSidebarSection(`section:${id}`)
  const sources = useHostThreads(computers)
  const rows = mergedThreads(sources, threads).sort((a, b) => order(a.task, b.task))
  const stores = paged ? sources.flatMap((source) => (source.store ? [source.store] : [])) : []
  if (!rows.length) return null
  return (
    <section className="min-w-0">
      <SectionHead
        title={title}
        icon={icon}
        count={rows.length + stores.reduce((sum, store) => sum + store.doneRemaining, 0)}
        open={open}
        onToggle={() => setOpen(!open)}
        controls={`all-hosts-${id}`}
      />
      <Collapse open={open} id={`all-hosts-${id}`}>
        {paged ? (
          <DoneThreadList rows={rows.map(mergedListRow)} hosts={stores} />
        ) : (
          <ThreadList rows={rows.map(mergedListRow)} />
        )}
      </Collapse>
    </section>
  )
}

/** Finished work is one list across hosts, so it does not interrupt each host's projects. */
function MergedDone({ computers }: { computers: Computer[] }) {
  return (
    <MergedSection
      computers={computers}
      id="done"
      title={t('Done')}
      icon={CheckCheck}
      threads={(source) => source.done}
      order={(a, b) => b.doneAt! - a.doneAt!}
      paged
    />
  )
}

/**
 * Every host's projects in one list: a repository several hosts have once, with each thread naming its host, and a
 * project on one host as that host lists it, with the host named on its row.
 */
function ProjectsAcrossHosts({
  groups,
  sources,
  computers,
  activeHost,
}: {
  groups: SharedProject[]
  sources: HostThreads[]
  computers: Computer[]
  activeHost: string
}) {
  const { open, setOpen } = useSharedSidebarSection('section:shared-projects')
  // A new project goes to the host on screen, or to one that is connected when that host is away.
  const target =
    computers.find((computer) => computer.id === activeHost && computer.status === 'connected') ??
    computers.find((computer) => computer.status === 'connected')
  const { preferences } = useAppSettings()
  const limit = Math.min(preferences.recentChats, EMBEDDED_THREAD_LIMIT)
  const saved = useSavedProjectOrder()
  const ordered = orderGroups(groups, saved.keys)
  const keys = ordered.map((group) => group.key)
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }))
  const drop = (event: DragEndEvent) => {
    const from = keys.indexOf(String(event.active.id)),
      to = event.over ? keys.indexOf(String(event.over.id)) : -1
    if (from < 0 || to < 0 || from === to) return
    const next = arrayMove(ordered, from, to)
    saved.set(next.map((group) => group.key))
    // Each host keeps the same order, so its own list and the phone agree; one that cannot take it keeps its own.
    for (const [host, ids] of hostOrders(next))
      if (computers.some((computer) => computer.id === host && computer.status === 'connected'))
        void invokeOn(host, 'projects.reorder', ids).catch(() => {})
  }
  return (
    <section className="min-w-0">
      <SectionHead
        title={t('Projects')}
        icon={FolderClosed}
        open={open}
        onToggle={() => setOpen(!open)}
        controls="all-hosts-shared-projects"
      >
        <AddProjectButton host={target} name />
      </SectionHead>
      <Collapse open={open} id="all-hosts-shared-projects" className="flex flex-col gap-0.5">
        {!groups.length && <FirstProject host={target} />}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
          <SortableContext items={keys} strategy={verticalListSortingStrategy}>
            {ordered.map((group) => {
              if (group.members.length > 1) return <SharedProjectRow key={group.key} group={group} sources={sources} />
              const { host, project } = group.members[0]!
              const source = sources.find((entry) => entry.host === host)
              const computer = computers.find((entry) => entry.id === host)
              if (!source || !computer) return null
              const available = computer.status === 'connected'
              return (
                <HostScope key={group.key} host={host} store={source.store}>
                  {/* The host on screen keeps its full project row: rename, files, terminals and the rest of its menu. */}
                  {host === activeHost ? (
                    <ProjectGroup project={project} previewLimit={EMBEDDED_THREAD_LIMIT} sortId={group.key} />
                  ) : (
                    <OtherHostProject
                      sortId={group.key}
                      host={host}
                      project={project}
                      tasks={source.tasks}
                      available={available}
                      openable={available || (canOpenOffline(computer.status) && hasOfflineCopy(host))}
                      limit={limit}
                    />
                  )}
                </HostScope>
              )
            })}
          </SortableContext>
        </DndContext>
      </Collapse>
    </section>
  )
}

/** Every host's threads outside any project in one list, each naming its host and acting there. */
function StandaloneAcrossHosts({
  sources,
  computers,
  activeHost,
}: {
  sources: HostThreads[]
  computers: Computer[]
  activeHost: string
}) {
  const { open, setOpen } = useSharedSidebarSection('section:shared-chats')
  // Kept the other way round, as each project's Show more is: a list starts bounded, and only a change is stored.
  const bounded = useSharedSidebarSection('preview:shared-chats')
  const { select } = useHostSelection()
  const { preferences } = useAppSettings()
  const preview = standaloneThreadPreview(
    sources.map((source) => ({
      ...source,
      activeId: source.host === activeHost ? source.store?.ui.activeTaskId : null,
      unread: source.store?.unread,
    })),
    Math.min(preferences.recentChats, EMBEDDED_THREAD_LIMIT),
    !bounded.open,
  )
  if (!preview.rows.length) return null
  // New thread goes to the host worked on last, passing over one that is away while another can start it now.
  const recent = preview.rows.flatMap(({ source }) => computers.find((computer) => computer.id === source.host) ?? [])
  const target =
    recent.find((computer) => computer.status === 'connected') ??
    computers.find((computer) => computer.id === activeHost && computer.status === 'connected') ??
    recent.find((computer) => canOpenOffline(computer.status) && hasOfflineCopy(computer.id))
  return (
    <section className="min-w-0">
      <SectionHead
        title={t('Threads')}
        icon={MessageCircle}
        open={open}
        onToggle={() => setOpen(!open)}
        controls="all-hosts-shared-chats"
      >
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          disabled={!target}
          aria-label={t('New thread without a project')}
          onClick={() => target && select(target.id, { kind: 'new', projectId: NO_PROJECT })}
        >
          <Plus size={14} />
        </Button>
      </SectionHead>
      <Collapse open={open} id="all-hosts-shared-chats">
        <div className="task-list relative flex flex-col gap-0.5 pt-1.5">
          {preview.rows.map(({ task, source, earlierRuns }) => (
            <HostScope key={`${source.host}:${task.id}`} host={source.host} store={source.store}>
              <TaskRow task={task} earlierRuns={earlierRuns} />
            </HostScope>
          ))}
          {preview.hasMore && <ShowMoreRow showAll={!bounded.open} onToggle={() => bounded.setOpen(!bounded.open)} />}
        </div>
      </Collapse>
    </section>
  )
}

function SharedProjectRow({ group, sources }: { group: SharedProject; sources: HostThreads[] }) {
  const { open, setOpen } = useSharedSidebarSection(`shared:${group.key}`)
  const { select } = useHostSelection()
  const { preferences } = useAppSettings()
  const rows = mergedThreads(
    sources.filter((source) => group.members.some((member) => member.host === source.host)),
    (source) =>
      source.active.filter(
        (task) =>
          !task.pinnedAt &&
          group.members.some((member) => member.host === source.host && member.project.id === task.projectId),
      ),
  ).sort((a, b) => b.task.lastActiveAt - a.task.lastActiveAt)
  // New thread and opening the project go to the host worked on last.
  const lead =
    group.members.find(
      (member) => member.host === rows[0]?.source.host && member.project.id === rows[0].task.projectId,
    ) ?? group.members[0]!
  const sortable = useSortableProject(group.key)
  const { activeHost } = useHostSelection()
  const computers = useComputers()?.computers ?? []
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? id
  // The same project on several hosts: each host's own new thread and project page, where its full menu lives.
  const contextMenu = useContextMenu(`${group.name} actions`, [
    {
      key: 'new',
      label: (
        <>
          <Plus size={14} /> {t('New thread')}
        </>
      ),
      onSelect: () => select(lead.host, { kind: 'new', projectId: lead.project.id }),
    },
    { key: 'hosts-sep', separator: true },
    ...group.members.map((member): MenuEntry => ({
      key: `host:${member.host}`,
      label: t('On {0}', { 0: hostName(member.host) }),
      submenu: [
        {
          key: 'new',
          label: t('New thread'),
          onSelect: () => select(member.host, { kind: 'new', projectId: member.project.id }),
        },
        {
          key: 'open',
          label: t('Open project'),
          title: t('Rename, files, terminals and the rest of the project’s actions on this host'),
          onSelect: () => select(member.host, { kind: 'project', projectId: member.project.id }),
        },
      ],
    })),
    { key: 'toggle-sep', separator: true },
    {
      key: 'toggle',
      label: (
        <>
          <ChevronRight size={14} className={open ? 'rotate-90' : ''} /> {open ? t('Collapse') : t('Expand')}
        </>
      ),
      onSelect: () => setOpen(!open),
    },
  ])
  const merged = rows.slice(0, preferences.recentChats).map(({ task, source }) => (
    <HostScope key={`${source.host}:${task.id}`} host={source.host} store={source.store}>
      <TaskRow task={task} nested />
    </HostScope>
  ))
  // On the host on screen it is that host's own project row, with its whole menu as on the phone, listing the threads
  // from every host; the other hosts' copies are reached from the same menu.
  const own = group.members.find((member) => member.host === activeHost)
  const ownSource = own && sources.find((source) => source.host === own.host)
  if (own && ownSource)
    return (
      <HostScope host={own.host} store={ownSource.store}>
        <ProjectGroup
          project={own.project}
          sortId={group.key}
          threads={merged}
          moreItems={group.members
            .filter((member) => member.host !== own.host)
            .map((member): MenuEntry => ({
              key: `host:${member.host}`,
              label: t('On {0}', { 0: hostName(member.host) }),
              submenu: [
                {
                  key: 'new',
                  label: t('New thread'),
                  onSelect: () => select(member.host, { kind: 'new', projectId: member.project.id }),
                },
                {
                  key: 'open',
                  label: t('Open project'),
                  title: t('Rename, files, terminals and the rest of the project’s actions on this host'),
                  onSelect: () => select(member.host, { kind: 'project', projectId: member.project.id }),
                },
              ],
            }))}
        />
      </HostScope>
    )
  return (
    <section
      ref={sortable.ref}
      style={sortable.style}
      className="project-group mb-0 [&:has(.task-list)]:mb-2.5 relative"
    >
      {contextMenu.menu}
      <div className={STICKY_PROJECT_CLASS}>
        <div
          {...sortable.listeners}
          role="button"
          tabIndex={0}
          aria-label={t('Open {0}', { '0': group.name })}
          onContextMenu={contextMenu.onContextMenu}
          className="project-row group/project flex min-h-[30px] items-center gap-2 rounded-(--radius-s) px-2 text-body leading-5 text-soft hover:bg-accent hover:text-foreground"
          onClick={() => {
            setOpen(true)
            select(lead.host, { kind: 'project', projectId: lead.project.id })
          }}
          onKeyDown={(event) => {
            contextMenu.onKeyDown(event)
            if (event.key === 'Enter') select(lead.host, { kind: 'project', projectId: lead.project.id })
          }}
        >
          {open ? (
            <FolderOpen size={15} className="flex-none text-muted-foreground" />
          ) : (
            <FolderClosed size={15} className="flex-none text-muted-foreground" />
          )}
          <FadeText
            text={group.name}
            className="project-name font-medium min-w-0 flex-1 overflow-hidden whitespace-nowrap"
          />
          <span
            className={`${ROW_ACTIONS_CLASS} group-hover/project:opacity-100 group-focus-within/project:opacity-100`}
          >
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={t('Toggle {0}', { '0': group.name })}
              title={open ? t('Collapse') : t('Expand')}
              onClick={(event) => {
                event.stopPropagation()
                setOpen(!open)
              }}
            >
              <ChevronRight size={14} className={open ? 'rotate-90' : ''} />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={t('New thread in {0}', { '0': group.name })}
              title={t('New thread')}
              onClick={(event) => {
                event.stopPropagation()
                select(lead.host, { kind: 'new', projectId: lead.project.id })
              }}
            >
              <Plus size={14} />
            </Button>
          </span>
        </div>
      </div>
      {open && <div className="task-list flex flex-col gap-0.5 pt-1.5">{merged}</div>}
    </section>
  )
}

const PROJECT_ORDER = 'ramu.sidebar.project-order'

/** The order this device last dropped every host's projects into, kept on the device and shared by its windows. */
function useSavedProjectOrder() {
  const read = () => {
    try {
      const value: unknown = JSON.parse(deviceStorage.getItem(PROJECT_ORDER) ?? '[]')
      return Array.isArray(value) ? value.filter((key): key is string => typeof key === 'string') : []
    } catch {
      return []
    }
  }
  const [keys, setKeys] = useState(read)
  useEffect(() => deviceStorage.subscribe((key) => key === PROJECT_ORDER && setKeys(read())), [])
  return {
    keys,
    set: (next: string[]) => {
      setKeys(next)
      deviceStorage.setItem(PROJECT_ORDER, JSON.stringify(next))
    },
  }
}
