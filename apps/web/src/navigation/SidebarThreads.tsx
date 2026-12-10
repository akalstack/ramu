import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cn } from 'cn'
import { NO_PROJECT, type Computer, type Project, type Task } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { showsThread } from '@ramu/shared/sections'
import { workGroup } from '@ramu/shared/workGroups'
import { BrandIcon } from '@/components/brand-icon'
import { Row } from '@/components/list-row'
import { SearchField } from '@/components/search-field'
import { ListFilter, MessagesSquare } from '@/icons'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { openThread } from './openThread'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'
import { TaskRow } from '../sidebar/projects/TaskRow'
import { threadProjectIcon, threadProjectName } from '../sidebar/projects/threadLists'
import { useComputers } from '../workspace/computers'
import { useHost } from '../workspace/HostProvider'
import { useHostSelection } from '../workspace/HostSelection'
import { HostScope, useWorkspace } from '../workspace/workspace'
import { useHostThreads, type HostThreads } from '../work/hostThreads'
import { ownHostId } from '../hosts'
import { ramuHosts } from './hostGroups'
import { chatThreadList } from './threadFold'
import { setThreadFilters, useThreadFilters, type ThreadShow } from '../sidebar/threadFilters'
import { PendingThreadsSection } from '../composer/WaitingThreads'
import { WorkLive } from '../live/WorkLive'

const SHOW_LABELS: Record<ThreadShow, string> = {
  all: 'All threads',
  'needs-you': 'Needs you',
  running: 'Running',
  archived: 'Archived',
}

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

/** Whether a thread matches the sidebar's filter by its title, project or chat app; everything does while it is empty. */
const matches = (task: Task, projects: Project[], query: string) => {
  const words = query.trim().toLowerCase()
  if (!words) return true
  const project = projects.find((entry) => entry.id === task.projectId)?.name ?? ''
  return `${task.title} ${project} ${task.channel?.name ?? ''}`.toLowerCase().includes(words)
}

/**
 * The sidebar's threads as one list across every paired host, with no group per host: live work first and done ones
 * behind one row, then each linked chat app's conversations under that app's name. With several hosts each row names
 * its host. The field filters by title or project, and the button beside it narrows to what needs the person or runs,
 * or to one host.
 */
export function SidebarThreads() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const hosts = ramuHosts(computers, ownHostId())
  const many = hosts.length > 1
  const [query, setQuery] = useState('')
  const { show, project, host: only } = useThreadFilters()
  // A host that is no longer paired cannot narrow the list.
  const onlyHost = hosts.some((host) => host.id === only) ? only : null
  const sources = useHostThreads(onlyHost ? hosts.filter((host) => host.id === onlyHost) : hosts)
  const projectNames = [
    ...new Set(sources.flatMap((source) => source.projects.map((entry) => entry.name)).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b))
  // A project no shown host has any more cannot narrow the list either.
  const onlyProject = project && projectNames.includes(project) ? project : null
  const filtered = show !== 'all' || !!onlyHost || !!onlyProject
  const items: MenuEntry[] = [
    ...(['all', 'needs-you', 'running', 'archived'] as const).map((key) => ({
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
    ...(many
      ? [
          ...(projectNames.length > 1 ? [] : [{ key: 'hosts-separator', separator: true as const }]),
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
  return (
    <div className="flex flex-col gap-0.5" aria-label={t('Threads')} role="group">
      <div className="flex items-center gap-1 pb-1.5">
        <SearchField
          value={query}
          onChange={setQuery}
          label={t('Filter threads')}
          size="sm"
          className="min-w-0 flex-1"
        />
        <Menu
          standard
          label={filtered ? t('Filter: {0}', { 0: filterName(show, onlyProject, onlyHost, hosts) }) : t('Filter')}
          align="end"
          items={items}
          className={cn(ICON_BUTTON_CLASS, 'size-[30px]', filtered && 'text-primary')}
          icon={<ListFilter size={15} />}
        />
      </div>
      {/* Threads started here while a host was away; each starts there once it is back. */}
      {sources.map((source) => (
        <PendingThreadsSection key={source.host} hostId={source.host} />
      ))}
      <ThreadList sources={sources} many={many} query={query} show={show} project={onlyProject} />
      {show !== 'archived' && <WorkLive sources={sources} project={null} />}
    </div>
  )
}

/** What the filter button says it narrows to, for its label. */
function filterName(show: ThreadShow, project: string | null, host: string | null, hosts: Computer[]) {
  const name = host ? hosts.find((entry) => entry.id === host)?.name : undefined
  return [show === 'all' ? '' : t(SHOW_LABELS[show]), project ?? '', name ?? ''].filter(Boolean).join(' · ')
}

/** A host's name, and that it is offline when it is. */
const hostTitle = (host: Computer) => (host.status === 'offline' ? t('{0} · offline', { 0: host.name }) : host.name)

/** Every shown host's threads in one list, then each chat app's conversations under that app's name. */
function ThreadList({
  sources,
  many,
  query,
  show,
  project,
}: {
  sources: HostThreads[]
  many: boolean
  query: string
  show: ThreadShow
  project: string | null
}) {
  useLanguage()
  const host = useHost()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const selected = showsThread(ws.ui, !!ws.composing) ? ws.ui.activeTaskId : null
  const sourceOf = new Map<string, HostThreads>()
  const listed: Task[] = []
  for (const source of sources)
    for (const task of source.tasks)
      if (
        (task.status === 'archived') === (show === 'archived') &&
        matches(task, source.projects, query) &&
        (!project || source.projects.find((entry) => entry.id === task.projectId)?.name === project) &&
        (show === 'all' || show === 'archived' || workGroup(task, task.goalState) === show)
      ) {
        sourceOf.set(task.id, source)
        listed.push(task)
      }
  const apps = new Map<string, { name: string; host: string; tasks: Task[] }>()
  for (const task of listed)
    if (task.projectId === NO_PROJECT && task.channel) {
      const owner = sourceOf.get(task.id)!.host
      const key = `${owner}:${task.channel.id}`
      const app = apps.get(key) ?? { name: task.channel.name, host: owner, tasks: [] }
      app.tasks.push(task)
      apps.set(key, app)
    }
  const rest = listed.filter((task) => !(task.projectId === NO_PROJECT && task.channel))
  const open = (task: Task) => {
    const owner = sourceOf.get(task.id)?.host
    if (owner === host.id) openThread(ws, task.id, { kind: 'threads' })
    else if (owner) select(owner, { kind: 'task', taskId: task.id })
  }
  const props = {
    sourceOf,
    many,
    query,
    selected: selected && sourceOf.get(selected)?.host === host.id ? selected : null,
    open,
  }
  return (
    <>
      <ThreadRows tasks={rest} {...props} />
      {[...apps].map(([key, app]) => (
        <ChatApp key={key} id={key.slice(app.host.length + 1)} name={app.name} host={app.host}>
          <ThreadRows tasks={app.tasks} {...props} />
        </ChatApp>
      ))}
    </>
  )
}

/** A linked chat app's conversations, under the app's name and mark. */
function ChatApp({ id, name, host, children }: { id: string; name: string; host: string; children: React.ReactNode }) {
  const computers = useComputers()?.computers ?? []
  const online = computers.find((entry) => entry.id === host)?.status !== 'offline'
  const kind = useChannelKinds(host, online).get(id)
  return (
    <div>
      <div className="flex h-7 items-end gap-1.5 px-2 pb-1 text-[length:var(--font-caption)] text-muted-foreground">
        {kind ? <BrandIcon brand={kind} size={12} /> : <MessagesSquare size={12} aria-hidden />}
        <span className="truncate">{name}</span>
      </div>
      {children}
    </div>
  )
}

/**
 * Threads as the sidebar lists them: what needs the person leads, then what runs, then what is finished and not yet
 * done. Done threads wait behind one quiet "N done" row. Each row is the app's one thread row, acting through its own
 * host, with its menu, renaming and actions.
 */
function ThreadRows({
  tasks,
  sourceOf,
  many,
  query,
  selected,
  open,
}: {
  tasks: Task[]
  sourceOf: Map<string, HostThreads>
  many: boolean
  query: string
  selected: string | null
  open: (task: Task) => void
}) {
  useLanguage()
  const [more, setMore] = useState(false)
  const [doneOpen, setDoneOpen] = useState(false)
  const [moreDone, setMoreDone] = useState(false)
  const list = chatThreadList(tasks, { query, selected, moreLive: more, doneOpen, moreDone })
  const filtering = !!query.trim()
  const thread = (task: Task) => {
    const source = sourceOf.get(task.id)
    if (!source) return null
    return (
      <HostScope key={`${source.host}:${task.id}`} host={source.host} store={source.store}>
        <TaskRow
          task={task}
          // Every row reads in up to three lines, as on the phone: title, project and state, then what it is on.
          wide
          projectName={threadProjectName(source.projects, task.projectId)}
          projectIcon={threadProjectIcon(source.projects, task.projectId)}
          // With several hosts each row says which one it is on, since the list no longer groups them.
          hideHost={!many}
          chat={{ selected: selected === task.id, open: () => open(task) }}
        />
      </HostScope>
    )
  }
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
