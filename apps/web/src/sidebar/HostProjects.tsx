import { SidebarDisclosureButton } from '@/components/sidebar-disclosure-button'
import { useIdentityView } from './identityView'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { useHeld } from '../lib/steadyActivity'
import {
  CheckCheck,
  MessageCircle,
  Pin,
  ChevronDown,
  ChevronRight,
  FolderOpen,
  FolderClosed,
  FolderPlus,
  Plus,
  type LucideIcon,
  Rocket,
  CircleCheck,
  SquarePen,
  Split,
} from 'lucide-react'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { useComputers, StatusDot, activityText, statusText } from '../workspace/computers'
import { useRestartingHosts } from '../workspace/restartingHosts'
import { useSyncingHosts } from '../workspace/hostSync'
import { rememberHostRows, useHostOverviews } from '../workspace/hostOverview'
import { HostScope, useWorkspaceOf, useWorkspacesOf } from '../workspace/workspace'
import { useHostSelection } from '../workspace/HostSelection'
import { useAppSettings } from '../settings/AppSettings'
import { useAddProject } from '../workspace/addProject'
import { t, useLanguage } from '../i18n'
import { FadeText } from '../FadeText'
import { ProjectsPanel } from './ProjectsPanel'
import { ThreadList, sectionRows, type ThreadListRow } from './projects/ThreadList'
import { TaskRow } from './projects/TaskRow'
import { OlderDoneRow } from './projects/OlderDoneRow'
import { WorkingDot } from './projects/TaskStateIcon'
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
import { projectGroups, useSeparateByHost, type SharedProject } from './projectsByHost'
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

/** One host filter and one consistent tree, with the host on screen retaining its project management controls. */
export function HostProjects() {
  useLanguage()
  const state = useComputers()
  const { preferences } = useAppSettings()
  const { activeHost } = useHostSelection()
  const [separate] = useSeparateByHost()
  const sources = useHostThreads(state?.computers ?? [])
  // Relative labels keep aging even when no provider event re-renders the list.
  const [, setTimeTick] = useState(0)
  useEffect(() => {
    const timer = window.setInterval(() => setTimeTick((tick) => tick + 1), 30_000)
    return () => window.clearInterval(timer)
  }, [])
  if (!state) return <ProjectsPanel />
  // One tree for any number of hosts: a lone host is a group without its header, so adding a second host or forgetting
  // it adds or drops a group beside this one instead of rebuilding the list (which reset what was open and scrolled).
  const solo = state.computers.length < 2
  const grouped = !solo && !state.scope
  const scoped = state.scope ? state.computers.filter((computer) => computer.id === state.scope) : state.computers
  // With every host on screen, projects are one list above the hosts, as on the phone, with a repository several hosts
  // have listed once, then every host's standalone threads; each host keeps its pinned threads.
  const byProject = grouped && !separate && !preferences.recentChatMode
  const groups = byProject ? projectGroups(sources) : []
  const hiddenOn = (host: string) =>
    new Set(groups.flatMap((group) => group.members.filter((m) => m.host === host).map((m) => m.project.id)))
  return (
    <div
      className={
        solo
          ? 'contents'
          : `flex flex-col gap-2 pb-4 pt-1 ${grouped ? 'px-2 [&>section+section]:border-t [&>section+section]:border-border [&>section+section]:pt-2' : ''}`
      }
    >
      {/* Merged lists and the host on screen share one selection, since a thread may be listed in either. */}
      <ThreadSelectionScope enabled={byProject}>
        {groups.length > 0 && (
          <ProjectsAcrossHosts groups={groups} sources={sources} computers={state.computers} activeHost={activeHost} />
        )}
        {byProject && <StandaloneAcrossHosts sources={sources} computers={state.computers} activeHost={activeHost} />}
        {grouped && preferences.recentChatMode ? (
          <MergedRecent computers={state.computers} />
        ) : (
          scoped.map((computer) => (
            <HostGroup
              key={computer.id}
              computer={computer}
              current={solo || computer.id === activeHost}
              grouped={grouped}
              hidden={byProject ? hiddenOn(computer.id) : undefined}
            />
          ))
        )}
      </ThreadSelectionScope>
      {grouped && <MergedDone computers={state.computers} />}
    </div>
  )
}

function HostGroup({
  computer,
  current,
  grouped,
  hidden,
}: {
  computer: Computer
  current: boolean
  grouped: boolean
  hidden?: ReadonlySet<string>
}) {
  const tree = useSidebarExpansion(computer.id)
  const { select } = useHostSelection()
  const addProject = useAddProject(computer.id)
  const restarting = useRestartingHosts().has(computer.id)
  const syncing = useSyncingHosts().has(computer.id)
  const open = !grouped || tree.isExpanded('host')
  const available = computer.status === 'connected'
  // Away, but kept here: its threads open from this device's copy, and new ones wait in the outbox.
  const openable = available || (canOpenOffline(computer.status) && hasOfflineCopy(computer.id))
  // The count drops to zero between a turn's steps; keep the last number through that gap.
  const lastWorking = useRef(0)
  if (computer.running > 0) lastWorking.current = computer.running
  const working = useHeld(computer.running > 0) ? lastWorking.current : 0
  return (
    <section
      aria-label={computer.name}
      // Ungrouped, the host's list lays out as if this wrapper were not there, as it did before groups existed.
      className={grouped ? 'min-w-0' : 'contents'}
      style={grouped ? ({ '--sticky-host-height': '2rem' } as CSSProperties) : undefined}
    >
      {grouped && (
        <div className="group/host sticky top-0 z-[6] flex min-h-8 items-center gap-0.5 bg-(--sidebar) px-1">
          {/* The whole row highlights, under the actions too, edge to edge with the project and thread rows below. */}
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-(--radius-s) group-hover/host:bg-accent"
          />
          <SidebarDisclosureButton
            // Room for the actions that appear over the row's end, so the name truncates before them.
            className="relative min-w-0 flex-1 text-foreground hover:bg-transparent group-hover/host:pr-[52px] group-focus-within/host:pr-[52px]"
            title={computer.name}
            aria-expanded={open}
            onClick={() => tree.setExpanded('host', !open)}
          >
            <ChevronDown size={12} className={`flex-none transition-transform ${open ? '' : '-rotate-90'}`} />
            <span className="inline-flex flex-none items-center" title={activityText(computer, restarting, syncing)}>
              <StatusDot status={computer.status} />
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{computer.name}</span>
            {available && computer.needsInput > 0 && (
              <span
                className="inline-flex flex-none items-center gap-1 text-caption tabular-nums text-foreground group-hover/host:opacity-0"
                title={t('{0} waiting', { 0: computer.needsInput })}
              >
                <span className="size-1.5 rounded-full bg-warn" />
                {computer.needsInput}
              </span>
            )}
            {available && working > 0 && (
              <span
                className="inline-flex flex-none items-center gap-1 text-caption tabular-nums text-muted-foreground group-hover/host:opacity-0"
                title={t('{0} working', { 0: working })}
              >
                <WorkingDot />
                {working}
              </span>
            )}
          </SidebarDisclosureButton>
          {/* Overlays the row's end, so counts sit flush right until the actions are wanted. */}
          <div className="absolute inset-y-0 right-1 flex items-center gap-0.5 bg-(--sidebar) opacity-0 group-hover/host:bg-transparent group-hover/host:opacity-100 focus-within:opacity-100">
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={`${t('Add project')} · ${computer.name}`}
              title={t('Add project…')}
              disabled={!available || addProject.busy}
              onClick={() => void addProject.add()}
            >
              <FolderPlus size={14} />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              disabled={!openable}
              aria-label={`${t('New thread')} · ${computer.name}`}
              title={t('New thread')}
              onClick={() => select(computer.id, { kind: 'new' })}
            >
              <Plus size={14} />
            </Button>
          </div>
        </div>
      )}
      {open &&
        (current ? (
          <ProjectsPanel embedded={grouped} hidden={hidden} />
        ) : (
          <OtherHostProjects computer={computer} embedded={grouped} hidden={hidden} />
        ))}
    </section>
  )
}

/** A host that is not on screen: its rows act on that host's store and open there through the selection. */
function OtherHostProjects({
  computer,
  embedded,
  hidden,
}: {
  computer: Computer
  embedded: boolean
  hidden?: ReadonlySet<string>
}) {
  const tree = useSidebarExpansion(computer.id)
  const identityView = useIdentityView(computer.id)
  const { select } = useHostSelection()
  const { preferences } = useAppSettings()
  const rows = useHostGroupRows(computer.id)
  const available = computer.status === 'connected'
  // Away, but kept here: its threads open from this device's copy, and new ones wait in the outbox.
  const openable = available || (canOpenOffline(computer.status) && hasOfflineCopy(computer.id))
  const all = rows.tasks
  const projects = hidden ? rows.projects.filter((project) => !hidden.has(project.id)) : rows.projects
  const { active, done } = sidebarThreads(all)
  const pinned = active.filter((task) => task.pinnedAt).sort(pinnedFirst)
  const loose = active.filter((task) => task.projectId === NO_PROJECT && !task.pinnedAt).sort(pinnedFirst)
  const loosePreview = useThreadPreview(
    computer.id,
    all,
    NO_PROJECT,
    embedded ? Math.min(preferences.recentChats, EMBEDDED_THREAD_LIMIT) : Infinity,
  )
  const projectsDomId = `host:${computer.id}:projects`
  const projectsOpen = embedded || tree.isExpanded('section:projects')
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
          {body ?? (
            <ThreadList
              rows={sectionRows([{ key: id, heading: null, items: tasks }], (task) => (
                <TaskRow
                  task={task}
                  hidePin={hidePin}
                  projectName={name === 'Threads' ? undefined : threadProjectName(projects, task.projectId)}
                />
              ))}
              footer={shared && rows.store && <OlderDoneRow hosts={[rows.store]} />}
            />
          )}
        </Collapse>
      </>
    )
  }
  return (
    <HostScope host={computer.id} store={rows.store}>
      <div className={embedded ? '' : 'px-2'}>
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
        {!embedded && (
          <SectionHead
            title={preferences.recentChatMode ? t('Recent threads') : t('Projects')}
            icon={preferences.recentChatMode ? MessageCircle : FolderClosed}
            open={projectsOpen}
            onToggle={() => tree.setExpanded('section:projects', !projectsOpen)}
            controls={projectsDomId}
          >
            {identityView.picker}
          </SectionHead>
        )}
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
                  limit={embedded ? Math.min(preferences.recentChats, EMBEDDED_THREAD_LIMIT) : preferences.recentChats}
                />
              ),
            )
          )}
        </Collapse>
        {!preferences.recentChatMode &&
          !hidden &&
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
        {!embedded && section('Done', 'section:done', done)}
        {rows.known && !rows.projects.length && !all.length && (
          <p className="px-2 py-1 text-caption text-muted-foreground">{t('No threads yet')}</p>
        )}
      </div>
    </HostScope>
  )
}

function OtherHostProject({
  host,
  project,
  tasks: all,
  available,
  openable,
  limit,
}: {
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
  return (
    <section className="project-group mb-0 [&:has(.task-list)]:mb-2.5 relative">
      {contextMenu.menu}
      <div className={STICKY_PROJECT_CLASS}>
        <div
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
function useHostThreads(computers: Computer[]) {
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

type HostThreads = ReturnType<typeof useHostThreads>[number]

function MergedRow({ task, source }: { task: Task; source: HostThreads }) {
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
function MergedRecent({ computers }: { computers: Computer[] }) {
  const rows = mergedThreads(useHostThreads(computers), (source) => source.active).sort(
    (a, b) => Number(!!b.task.pinnedAt) - Number(!!a.task.pinnedAt) || b.task.lastActiveAt - a.task.lastActiveAt,
  )
  return (
    <section className="min-w-0">
      <ThreadList rows={rows.map(mergedListRow)} />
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
        <ThreadList rows={rows.map(mergedListRow)} footer={paged && <OlderDoneRow hosts={stores} />} />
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
  const [, setSeparate] = useSeparateByHost()
  const { preferences } = useAppSettings()
  const limit = Math.min(preferences.recentChats, EMBEDDED_THREAD_LIMIT)
  return (
    <section className="min-w-0">
      <SectionHead
        title={t('Projects')}
        icon={FolderClosed}
        open={open}
        onToggle={() => setOpen(!open)}
        controls="all-hosts-shared-projects"
      >
        <Button
          variant="ghost"
          size="icon-xs"
          className={ICON_BUTTON_CLASS}
          aria-label={t('Separate by host')}
          title={t('Separate by host')}
          onClick={() => setSeparate(true)}
        >
          <Split size={14} />
        </Button>
      </SectionHead>
      <Collapse open={open} id="all-hosts-shared-projects" className="flex flex-col gap-0.5">
        {groups.map((group) => {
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
                <ProjectGroup project={project} previewLimit={EMBEDDED_THREAD_LIMIT} />
              ) : (
                <OtherHostProject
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
        <div className="task-list relative flex flex-col gap-0.5 pt-0.5">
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
  return (
    <section className="project-group mb-0 [&:has(.task-list)]:mb-2.5 relative">
      <div className={STICKY_PROJECT_CLASS}>
        <div
          role="button"
          tabIndex={0}
          aria-label={t('Open {0}', { '0': group.name })}
          className="project-row group/project flex min-h-[30px] items-center gap-2 rounded-(--radius-s) px-2 text-body leading-5 text-soft hover:bg-accent hover:text-foreground"
          onClick={() => {
            setOpen(true)
            select(lead.host, { kind: 'project', projectId: lead.project.id })
          }}
          onKeyDown={(event) => {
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
      {open && (
        <div className="task-list flex flex-col gap-0.5">
          {rows.slice(0, preferences.recentChats).map(({ task, source }) => (
            <HostScope key={`${source.host}:${task.id}`} host={source.host} store={source.store}>
              <TaskRow task={task} nested />
            </HostScope>
          ))}
        </div>
      )}
    </section>
  )
}
