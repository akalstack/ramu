import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { NO_PROJECT, workTabsShown, type Computer, type GlobalPage, type Task, type WorkTab } from '@ramu/shared/types'
import { formatChatDay } from '@ramu/shared/chat/chatDates'
import {
  groupByState,
  nestUnderParents,
  oneAgentForAll,
  parentThreadId,
  type HostThread,
  type ThreadStateKey,
} from '@ramu/shared/workThreads'
import { Tabs } from '@/components/ui/tabs'
import { Circle, CircleAlert, Eye, FolderOpen, LoaderCircle, MessageCircle, Pin, SquarePen } from '@/icons'
import { Button } from '@/components/desktop-button'
import { PageHeader } from '@/components/page-header'
import { RoutinesPage } from '../routines/RoutinesPage'
import { PullRequestsPage, useOpenPullRequestRows } from '../git/PullRequestsPage'
import { pullRequestCounts } from '@ramu/shared/countBadges'
import { PagesPage } from '../pages/PagesPage'
import { IssuesPage, useIssuesAvailable } from './IssuesPage'
import { NeedsYouEmpty, NeedsYouTabsList } from '../needs-you/NeedsYouParts'
import { currentLanguage, t, useLanguage } from '../i18n'
import { Dropdown, Menu, type MenuEntry } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { MergedRow, useHostThreads, type HostThreads } from './hostThreads'
import { withDayHeadings } from './dayHeadings'
import { ThreadList, type ThreadListRow } from '../sidebar/projects/ThreadList'
import { DoneThreadList } from '../sidebar/projects/OlderDoneRow'
import { ThreadSelectionScope } from '../sidebar/projects/ThreadSelectionBar'
import { archivedThreads, takeArchivedRequest } from '../sidebar/projects/threadLists'
import { pinnedFirst } from '../sidebar/projects/constants'
import { WorkLive } from '../live/WorkLive'
import { PendingThreadsSection } from '../composer/WaitingThreads'
import { projectToOpen } from './projectHost'
import { useHostsIdentities } from '../workspace/identities'

/** Everything started or waiting to be: threads, routines, issues, pull requests and artifacts, one tab each. */
export function WorkPage({
  tab,
  createRoutineRequested,
  onCreateRoutineHandled,
}: {
  tab: WorkTab
  createRoutineRequested: boolean
  onCreateRoutineHandled: () => void
}) {
  useLanguage()
  const ws = useWorkspace()
  // Pull requests waiting on the person in red, the other open ones as a plain number.
  const pulls = pullRequestCounts(useOpenPullRequestRows())
  const issues = useIssuesAvailable()
  const labels: Record<WorkTab, string> = {
    work: t('Threads'),
    routines: t('Routines'),
    issues: t('Issues'),
    pulls: t('Pull requests'),
    artifacts: t('Artifacts'),
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        tabs={
          <Tabs value={tab} onValueChange={(value) => ws.setSidebar(value as GlobalPage)} className="h-full">
            <NeedsYouTabsList
              tabs={workTabsShown(issues, tab).map((id) => ({
                id,
                label: labels[id],
                count: id === 'pulls' ? pulls.other : 0,
                badge: id === 'pulls' ? pulls.waiting : 0,
              }))}
            />
          </Tabs>
        }
      />
      <div className="flex min-h-0 min-w-0 flex-1">
        {tab === 'work' && <WorkThreads />}
        {tab === 'routines' && (
          <RoutinesPage createRequested={createRoutineRequested} onCreateHandled={onCreateRoutineHandled} />
        )}
        {tab === 'issues' && <IssuesPage />}
        {tab === 'pulls' && <PullRequestsPage />}
        {tab === 'artifacts' && <PagesPage />}
      </div>
    </div>
  )
}

type ThreadState = 'active' | 'done' | 'archived'

/** A project filter names a project by its name, so a repository on several hosts is one choice. */
const ALL = ''
const projectKey = (source: HostThreads, task: Task) =>
  task.projectId === NO_PROJECT
    ? NO_PROJECT
    : `name:${source.projects.find((project) => project.id === task.projectId)?.name ?? task.projectId}`

function Heading({ icon, label, count }: { icon?: ReactNode; label: string; count?: number }) {
  return (
    <h3 className="m-0 flex min-h-7 items-center gap-2 px-2 text-caption font-medium text-muted-foreground [&_svg]:size-3.5">
      {icon}
      <span className="truncate">{label}</span>
      {count !== undefined && <span className="tabular-nums font-normal">{count}</span>}
    </h3>
  )
}

/** Threads across hosts by what they need, filtered by project, host and state. */
function WorkThreads() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const sources = useHostThreads(computers)
  const [state, setState] = useState<ThreadState>(() => (takeArchivedRequest() ? 'archived' : 'active'))
  useEffect(() => {
    const show = () => {
      if (takeArchivedRequest()) setState('archived')
    }
    window.addEventListener('ramu:archived', show)
    return () => window.removeEventListener('ramu:archived', show)
  }, [])
  const [host, setHost] = useState(ALL)
  // Threads whose started threads are folded away, by host and id.
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const [project, setProject] = useState(ALL)
  const [identity, setIdentity] = useState(ALL)
  const shown = sources.filter((source) => host === ALL || source.host === host)
  // Identities are named alike across hosts (copying settings keeps their ids), so one choice covers every host.
  const identitiesOf = useHostsIdentities(sources.map((source) => source.host))
  const identityNames = [
    ...new Map(
      sources.flatMap((source) =>
        (identitiesOf(source.host)?.settings.identities ?? []).map((entry) => [entry.id, entry.name] as const),
      ),
    ),
  ].sort((a, b) => a[1].localeCompare(b[1]))
  const identityOf = (source: HostThreads, task: Task) =>
    identitiesOf(source.host)?.projects.find((entry) => entry.projectId === task.projectId)?.identityId
  const { activeHost, select } = useHostSelection()
  // A project picked in the filter opens from here: its files, Git, pull requests, deploys and its own threads.
  const opening = project.startsWith('name:')
    ? projectToOpen(shown, project.slice('name:'.length), activeHost, (id) =>
        computers.some((computer) => computer.id === id && computer.status === 'connected'),
      )
    : undefined
  const projectNames = useMemo(
    () =>
      [...new Set(sources.flatMap((source) => source.projects.map((entry) => entry.name)))].sort((a, b) =>
        a.localeCompare(b),
      ),
    [sources],
  )
  const pick = (source: HostThreads, tasks: Task[]): HostThread[] =>
    tasks
      .filter((task) => project === ALL || projectKey(source, task) === project)
      .filter((task) => identity === ALL || identityOf(source, task) === identity)
      .map((task) => ({ host: source.host, task }))
  const hideAgents = oneAgentForAll(shown.flatMap((source) => source.tasks))
  const keyOf = (thread: HostThread) => `${thread.host}:${thread.task.id}`
  const row = (thread: HostThread, nest?: { depth: number; descendants: number }): ThreadListRow => {
    const source = sources.find((entry) => entry.host === thread.host)
    const key = keyOf(thread)
    return {
      key,
      taskId: thread.task.id,
      render: () =>
        source && (
          <MergedRow
            task={thread.task}
            source={source}
            hideAgents={hideAgents}
            depth={nest?.depth}
            subthreads={
              nest?.descendants
                ? {
                    count: nest.descendants,
                    open: !folded.has(key),
                    onToggle: () =>
                      setFolded((current) => {
                        const next = new Set(current)
                        if (!next.delete(key)) next.add(key)
                        return next
                      }),
                  }
                : undefined
            }
          />
        ),
    }
  }
  // A thread sits under the thread on its host that started it, when both are in one section.
  const nested = (threads: HostThread[]) =>
    nestUnderParents(
      threads,
      keyOf,
      (thread) => {
        const parent = parentThreadId(thread.task)
        return parent && `${thread.host}:${parent}`
      },
      (key) => folded.has(key),
    ).map((entry) => row(entry.thread, entry))

  let list: ReactNode
  if (state === 'active') {
    // Pinned threads lead, whatever their state; the rest list by what they need, most recent first in each.
    const open = shown.flatMap((source) => pick(source, source.active)).sort((a, b) => pinnedFirst(a.task, b.task))
    const pinned = open.filter((thread) => thread.task.pinnedAt)
    const sections = [
      ...(pinned.length ? [{ key: 'pinned', label: t('Pinned'), icon: <Pin />, threads: pinned }] : []),
      ...groupByState(
        open.filter((thread) => !thread.task.pinnedAt).map((thread) => ({ ...thread, status: thread.task.status })),
      ).map((group) => ({
        key: group.key,
        label: t(group.label),
        icon: STATE_ICONS[group.key],
        threads: group.threads,
      })),
    ]
    const rows = sections.flatMap((section): ThreadListRow[] => [
      {
        key: `group:${section.key}`,
        heading: true,
        render: () => <Heading icon={section.icon} label={section.label} count={section.threads.length} />,
      },
      ...nested(section.threads),
    ])
    list = rows.length ? (
      <ThreadList rows={rows} />
    ) : (
      <NeedsYouEmpty
        icon={<MessageCircle />}
        title={t('No threads running')}
        detail={t('Threads you, Ramu, your routines and your channels start are listed here.')}
      />
    )
  } else {
    const finished = state === 'done'
    const threads = shown
      .flatMap((source) => pick(source, finished ? source.done : archivedThreads(source.tasks)))
      .sort((a, b) => (finished ? b.task.doneAt! - a.task.doneAt! : b.task.lastActiveAt - a.task.lastActiveAt))
    const at = new Map(
      threads.map((thread) => [thread.task.id, finished ? thread.task.doneAt! : thread.task.lastActiveAt]),
    )
    // Finished threads beyond the newest are read from each host a page at a time; archived ones are all held.
    const stores = finished ? shown.flatMap((source) => (source.store ? [source.store] : [])) : []
    list = threads.length ? (
      <DoneThreadList
        key={`${state}:${host}:${project}:${identity}`}
        rows={threads.map((thread) => row(thread))}
        hosts={stores}
        preview={false}
        arrange={(page) =>
          withDayHeadings(
            page,
            (id) => formatChatDay(at.get(id) ?? 0, Date.now(), currentLanguage()),
            (day) => <Heading label={day} />,
          )
        }
      />
    ) : (
      <NeedsYouEmpty
        icon={<MessageCircle />}
        title={finished ? t('No finished threads') : t('No archived threads')}
        detail={
          finished
            ? t('Threads marked done are listed here, newest first.')
            : t('Archived threads are listed here until they are deleted.')
        }
      />
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-5 pb-10">
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            label={t('State')}
            className={FILTER}
            value={state}
            onChange={(value) => setState(value as ThreadState)}
            options={[
              { value: 'active', label: t('Active') },
              { value: 'done', label: t('Done') },
              { value: 'archived', label: t('Archived') },
            ]}
          />
          <Dropdown
            label={t('Project')}
            className={FILTER}
            value={project}
            onChange={setProject}
            options={[
              { value: ALL, label: t('All projects') },
              { value: NO_PROJECT, label: t('No project') },
              ...projectNames.map((name) => ({ value: `name:${name}`, label: name })),
            ]}
          />
          {identityNames.length > 1 && (
            <Dropdown
              label={t('Identity')}
              className={FILTER}
              value={identity}
              onChange={setIdentity}
              options={[
                { value: ALL, label: t('All identities') },
                ...identityNames.map(([id, name]) => ({ value: id, label: name })),
              ]}
            />
          )}
          {computers.length > 1 && (
            <Dropdown
              label={t('Host')}
              className={FILTER}
              value={host}
              onChange={setHost}
              options={[
                { value: ALL, label: t('All hosts') },
                ...computers.map((computer) => ({ value: computer.id, label: computer.name })),
              ]}
            />
          )}
          <span className="ml-auto" />
          {opening && (
            <Button
              variant="secondary"
              className="min-h-[30px] gap-2 rounded-(--radius-s) bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover"
              onClick={() => select(opening.host, { kind: 'project', projectId: opening.projectId })}
            >
              <FolderOpen size={14} aria-hidden />
              {t('Open project')}
            </Button>
          )}
          <NewThreadMenu sources={sources} computers={computers} />
        </div>
        {/* Threads started here while a host was away; each starts there once it is back. */}
        {state === 'active' && shown.map((source) => <PendingThreadsSection key={source.host} hostId={source.host} />)}
        {state === 'active' && (
          <WorkLive sources={shown} project={project === ALL ? null : project.replace(/^name:/, '')} />
        )}
        <ThreadSelectionScope>{list}</ThreadSelectionScope>
      </div>
    </div>
  )
}

const STATE_ICONS: Record<ThreadStateKey, ReactNode> = {
  'needs-you': <CircleAlert />,
  working: <LoaderCircle />,
  review: <Eye />,
  idle: <Circle />,
}

// Filters sit in one row with New thread; select triggers otherwise stretch to the row's width.
const FILTER = 'w-auto! max-w-[220px]'

/** New thread in a chosen project, on the host the project is on, with no Ramu turn. */
function NewThreadMenu({ sources, computers }: { sources: HostThreads[]; computers: Computer[] }) {
  useLanguage()
  const { activeHost, select } = useHostSelection()
  const many = computers.length > 1
  const reachable = (id: string) => computers.find((computer) => computer.id === id)?.status === 'connected'
  const items: MenuEntry[] = [
    ...sources.flatMap((source): MenuEntry[] =>
      source.projects.length && reachable(source.host)
        ? [
            ...(many
              ? [
                  {
                    key: `heading:${source.host}`,
                    heading: computers.find((computer) => computer.id === source.host)?.name ?? source.host,
                  },
                ]
              : []),
            ...source.projects.map((entry) => ({
              key: `${source.host}:${entry.id}`,
              label: entry.name,
              onSelect: () => select(source.host, { kind: 'new', projectId: entry.id }),
            })),
          ]
        : [],
    ),
    { key: 'separator', separator: true },
    {
      key: 'none',
      label: t('No project'),
      onSelect: () => select(activeHost, { kind: 'new', projectId: NO_PROJECT }),
    },
  ]
  return (
    <Menu
      standard
      label={t('New thread')}
      align="end"
      items={items}
      menuClassName="max-h-[60vh] overflow-auto"
      className="flex min-h-[30px] items-center gap-2 rounded-(--radius-s) bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover"
      icon={
        <>
          <SquarePen size={14} aria-hidden />
          {t('New thread')}
        </>
      }
    />
  )
}
