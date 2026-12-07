import { useQueries } from '@tanstack/react-query'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import {
  Archive,
  CheckCheck,
  ChevronDown,
  Circle,
  CircleCheck,
  Clock,
  GitMerge,
  GitPullRequest,
  Laptop,
  LoaderCircle,
  X,
  type LucideIcon,
} from '@/icons'
import { BOARD_LABELS, boardColumns, type BoardColumn } from '@ramu/shared/chat/threadLifecycle'
import { pullRequestStageDetail, type MergedPullRequestRow } from '@ramu/shared/pullRequests'
import { matchesWords } from '@ramu/shared/search/matchWords'
import { listedThreads, threadProjectKey } from '@ramu/shared/threadList'
import { oneAgentForAll, type HostThread } from '@ramu/shared/workThreads'
import { WORK_GROUP_LABELS, type WorkGroupKey } from '@ramu/shared/workGroups'
import type { Task } from '@ramu/shared/types'
import { DropOverlay } from '@/components/drop-overlay'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { showPullRequest } from '../git/PullRequestsPage'
import { useWorkspace } from '../workspace/workspace'
import { useAddProject } from '../workspace/addProject'
import { useHost } from '../workspace/HostProvider'
import { useComputers, useScopedHosts } from '../workspace/computers'
import { MergedRow, useHostThreads, type HostThreads } from './hostThreads'
import { Collapse } from '../sidebar/projects/Collapse'
import { useFolderDrop } from '../sidebar/projects/dnd'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { DoneThreadList } from '../sidebar/projects/OlderDoneRow'
import type { ThreadListRow } from '../sidebar/projects/ThreadList'
import { ThreadSelectionScope } from '../sidebar/projects/ThreadSelectionBar'
import { workSections, type WorkSection } from '../sidebar/projects/threadLists'
import { useSharedSidebarSection, useSidebarExpansion } from '../sidebar/projects/sidebarExpansion'
import { selectTopic, useRamuTopics, useSelectedTopic } from '../ramu/topics'
import { clearThreadFilters, isFiltered, useThreadFilters } from '../sidebar/threadFilters'
import { useHostsIdentities } from '../workspace/identities'
import { BoardRow } from '../sidebar/ThreadBoard'

/** How many threads Ready to land and Idle list before Show more. */
const THREAD_LIMIT = 10

const BOARD_ICONS: Record<BoardColumn, LucideIcon> = {
  queued: Circle,
  running: LoaderCircle,
  waiting: Clock,
  verified: CircleCheck,
  delivered: GitMerge,
}
const LABELS: Record<WorkSection['key'], string> = { pinned: 'Pinned', ...WORK_GROUP_LABELS }
// Each group keeps the key its state had in the thread list before, so a group the person closed stays closed.
const SECTION_KEYS: Partial<Record<WorkSection['key'], string>> = {
  pinned: 'section:pinned',
  running: 'section:state:working',
  landing: 'section:state:review',
}
const sectionKey = (key: WorkSection['key']) => SECTION_KEYS[key] ?? `section:state:${key}`

/**
 * Work's one list, across the page: every thread on the hosts the host filter shows, with or without a project, by what
 * it needs (Needs you, Running, Waiting for room, Ready to land with the pull requests waiting on the person, Idle),
 * then the finished ones folded under Done. The filter chips above it choose the state, the project, the identity and
 * the host, and `query` narrows it by title or project. A row from another host acts through that host.
 */
export function WorkList({ query, pullRequests }: { query: string; pullRequests: MergedPullRequestRow[] }) {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const tree = useSidebarExpansion(host.id)
  const doneSection = useSharedSidebarSection('section:done')
  const archivedSection = useSharedSidebarSection('section:archived')
  const folders = useFolderDrop(useAddProject())
  const filters = useThreadFilters()
  const scoped = useScopedHosts()
  const all = useHostThreads(scoped)
  const computers = useComputers()?.computers ?? []
  // Beside one of Ramu's topics the list follows it, on the host the topic lives on, until its chip is cleared.
  const topicId = useSelectedTopic(host.id)
  const topic = useRamuTopics(host.id, !!topicId && host.status !== 'offline').data?.find(
    (entry) => entry.id === topicId,
  )
  const icons = useTopicIcons(all.map((source) => source.host))
  const identitiesOf = useHostsIdentities(all.map((source) => source.host))
  const identityOf = (source: HostThreads, task: Task) =>
    identitiesOf(source.host)?.projects.find((entry) => entry.projectId === task.projectId)?.identityId
  const sources = (topic ? all.filter((source) => source.host === host.id) : all).map((source) =>
    filters.identity === null && !query
      ? source
      : {
          ...source,
          tasks: source.tasks.filter(
            (task) =>
              (filters.identity === null || identityOf(source, task) === filters.identity) &&
              (!query || matchesWords(`${task.title} ${threadProjectKey(source, task)}`, query)),
          ),
        },
  )
  const listed = listedThreads(sources, filters, topic ?? null)
  const sourceOf = new Map<string, HostThreads>()
  for (const source of sources) for (const task of source.tasks) sourceOf.set(task.id, source)
  const showAll = (key: WorkGroupKey) => !tree.isExpanded(`preview:state:${key}`)
  const folded = (taskId: string) => !tree.isExpanded(`subthreads:${taskId}`)
  const tasks = (threads: HostThread[]) => threads.map((thread) => thread.task)
  const { sections, earlierRuns } = workSections(tasks(listed.active), {
    limit: THREAD_LIMIT,
    expanded: showAll,
    folded,
    activeId: ws.ui.activeTaskId,
    unread: ws.unread,
  })
  const showActive = filters.status === 'active' || filters.status === 'all'
  const showDone = filters.status !== 'archived'
  const showArchived = filters.status === 'archived' || filters.status === 'all'
  // Pull requests waiting on the person land as threads do, so they join Ready to land under the same filters.
  const scopedIds = new Set(scoped.map((entry) => entry.id))
  const landing =
    showActive && !topic
      ? pullRequests.filter(
          (row) =>
            scopedIds.has(row.host) &&
            (filters.project === null || row.projectName === filters.project) &&
            (!query || matchesWords(`${row.pr.title} ${row.projectName}`, query)),
        )
      : []
  const shown =
    landing.length && !sections.some((section) => section.key === 'landing') ? withLanding(sections) : sections
  // One agent on every thread would put the same mark on every row.
  const hideAgents = oneAgentForAll(sources.flatMap((source) => source.tasks))
  const many = computers.length > 1
  const row = (task: Task, extra: Omit<Parameters<typeof MergedRow>[0], 'task' | 'source'> = {}) => {
    const source = sourceOf.get(task.id)
    return source ? (
      <MergedRow
        task={task}
        source={source}
        hideAgents={hideAgents}
        wide={{ icon: icons.get(`${source.host}:${task.id}`) }}
        {...extra}
      />
    ) : null
  }
  const rowsOf = (threads: HostThread[]): ThreadListRow[] =>
    threads.map(({ host: owner, task }) => ({ key: `${owner}:${task.id}`, taskId: task.id, render: () => row(task) }))
  // Older finished threads are read from each host a page at a time.
  const pagers = sources.flatMap((source) => (source.store ? [source.store] : []))
  const filtered = isFiltered(filters) || !!query
  const empty =
    (!showActive || (!listed.active.length && !landing.length)) &&
    (!showDone || !listed.done.length) &&
    (!showArchived || !listed.archived.length)

  return (
    <div
      className="tasks-panel relative flex flex-col"
      aria-label={t('Threads')}
      onDragOver={folders.onDragOver}
      onDragLeave={folders.onDragLeave}
      onDrop={folders.onDrop}
    >
      {folders.folderOver && <DropOverlay label={t('Drop to add as a project')} />}
      {topic && (
        <div className="mb-1 flex min-h-7 items-center gap-1 rounded-(--radius-s) bg-fill pl-2 text-caption text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">{t('Threads in {0}', { 0: topic.title })}</span>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={t('Show all threads')}
            title={t('Show all threads')}
            onClick={() => selectTopic(host.id, null)}
          >
            <X />
          </Button>
        </div>
      )}
      <ThreadSelectionScope>
        {empty && (
          <div className="empty-tasks flex flex-col items-start gap-1 px-2 py-3 text-caption text-muted-foreground">
            {filtered ? t('No threads match these filters') : t('No threads yet')}
            {filtered && (
              <Button variant="link" size="xs" className="h-auto p-0" onClick={clearThreadFilters}>
                {t('Clear filters')}
              </Button>
            )}
          </div>
        )}
        {showActive &&
          filters.grouping === 'board' &&
          boardColumns(tasks(listed.active)).map((column) => {
            const key = `section:board:${column.key}`
            const open = tree.isExpanded(key)
            const id = `threads-board-${column.key}`
            return (
              <div key={column.key}>
                <SectionHead
                  title={t(BOARD_LABELS[column.key])}
                  icon={BOARD_ICONS[column.key]}
                  count={column.tasks.length}
                  open={open}
                  onToggle={() => tree.setExpanded(key, !open)}
                  controls={id}
                />
                <Collapse open={open} id={id} className="task-list flex flex-col gap-0.5">
                  {column.tasks.map((task) => {
                    const source = sourceOf.get(task.id)
                    return source ? (
                      <BoardRow key={task.id} task={task} source={source} hideAgents={hideAgents} />
                    ) : null
                  })}
                </Collapse>
              </div>
            )
          })}
        {showActive &&
          filters.grouping !== 'board' &&
          shown.map((section) => {
            const open = tree.isExpanded(sectionKey(section.key))
            const id = `threads-${section.key}`
            const capped = section.key === 'landing' || section.key === 'idle'
            const expanded = capped && showAll(section.key as WorkGroupKey)
            const roots = section.rows.filter((entry) => entry.depth === 0).length
            const requests = section.key === 'landing' ? landing : []
            return (
              <div key={section.key}>
                <SectionHead
                  title={t(LABELS[section.key])}
                  count={section.total + requests.length}
                  open={open}
                  onToggle={() => tree.setExpanded(sectionKey(section.key), !open)}
                  controls={id}
                />
                <Collapse open={open} id={id} className="task-list flex flex-col gap-0.5">
                  {section.rows.map((entry) => (
                    <div key={entry.thread.id} className="contents">
                      {row(entry.thread, {
                        depth: entry.depth,
                        hidePin: section.key === 'pinned',
                        earlierRuns: earlierRuns[entry.thread.id],
                        subthreads: entry.descendants
                          ? {
                              count: entry.descendants,
                              open: !folded(entry.thread.id),
                              onToggle: () =>
                                tree.setExpanded(`subthreads:${entry.thread.id}`, folded(entry.thread.id)),
                            }
                          : undefined,
                      })}
                    </div>
                  ))}
                  {requests.map((request) => (
                    <PullRequestRow
                      key={request.pr.url}
                      row={request}
                      hostName={many ? computers.find((entry) => entry.id === request.host)?.name : undefined}
                      onOpen={() => showPullRequest(ws, request.pr.url, false)}
                    />
                  ))}
                  {capped && (section.hidden > 0 || (expanded && roots > THREAD_LIMIT)) && (
                    <ShowMoreRow
                      showAll={expanded}
                      onToggle={() => tree.setExpanded(`preview:state:${section.key}`, expanded)}
                    />
                  )}
                </Collapse>
              </div>
            )
          })}
        {showDone && listed.done.length > 0 && (
          <FoldedGroup
            id="done-chats"
            title={t('Done')}
            icon={CheckCheck}
            count={listed.done.length}
            // Asked for on its own, Done is the list; beside the open threads it starts folded.
            open={filters.status === 'done' || doneSection.open}
            onToggle={filters.status === 'done' ? undefined : () => doneSection.setOpen(!doneSection.open)}
          >
            <DoneThreadList rows={rowsOf(listed.done)} hosts={pagers} preview={filters.status !== 'done'} />
          </FoldedGroup>
        )}
        {showArchived && listed.archived.length > 0 && (
          <FoldedGroup
            id="archived-chats"
            title={t('Archived')}
            icon={Archive}
            count={listed.archived.length}
            open={filters.status === 'archived' || archivedSection.open}
            onToggle={filters.status === 'archived' ? undefined : () => archivedSection.setOpen(!archivedSection.open)}
          >
            <DoneThreadList rows={rowsOf(listed.archived)} hosts={[]} preview={filters.status !== 'archived'} />
          </FoldedGroup>
        )}
      </ThreadSelectionScope>
    </div>
  )
}

/** The sections with an empty Ready to land in its place, for pull requests waiting when no thread is ready. */
function withLanding(sections: WorkSection[]): WorkSection[] {
  const landing: WorkSection = { key: 'landing', rows: [], total: 0, hidden: 0 }
  const idle = sections.findIndex((section) => section.key === 'idle')
  return idle < 0 ? [...sections, landing] : [...sections.slice(0, idle), landing, ...sections.slice(idle)]
}

/** Each thread's topic emoji on every listed host, by `host:taskId`, for the project column of its row. */
function useTopicIcons(hosts: string[]): Map<string, string> {
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'ramuChat.topics'),
      queryFn: () => queryInvokerFor(host)('ramuChat.topics'),
      staleTime: 30_000,
      retry: false,
    })),
  })
  const icons = new Map<string, string>()
  results.forEach((result, index) => {
    for (const topic of result.data ?? [])
      if (topic.icon) for (const taskId of topic.threadIds) icons.set(`${hosts[index]}:${taskId}`, topic.icon)
  })
  return icons
}

/** A pull request waiting on the person, in Ready to land: laid out as Work's thread rows, opening the pull request. */
function PullRequestRow({
  row,
  hostName,
  onOpen,
}: {
  row: MergedPullRequestRow
  hostName?: string
  onOpen: () => void
}) {
  useLanguage()
  const detail = pullRequestStageDetail({ stage: row.stage, waiting: row.pr.waiting }, t)
  return (
    <RowButton
      className="h-9 min-h-9 gap-2 rounded-(--radius-s) px-2 py-0 text-control leading-5 hover:bg-(--row-hover)"
      title={`#${row.pr.number} ${row.pr.title} · ${detail}`}
      onClick={onOpen}
    >
      <GitPullRequest size={14} className="flex-none text-muted-foreground" aria-hidden />
      <span className="max-w-[300px] min-w-0 flex-[0_1_auto] truncate text-foreground">
        #{row.pr.number} {row.pr.title}
      </span>
      <span className="min-w-0 flex-1 truncate text-muted-foreground">{detail}</span>
      <span className="w-32 flex-none truncate text-caption text-muted-foreground">{row.projectName}</span>
      {hostName && (
        <span className="flex w-[92px] flex-none items-center gap-1.5 overflow-hidden text-caption text-muted-foreground">
          <Laptop size={12} className="flex-none" aria-hidden />
          <span className="truncate">{hostName}</span>
        </span>
      )}
      <span className="w-9 flex-none text-right text-caption tabular-nums text-muted-foreground">
        {timeAgo(row.pr.updatedAt)}
      </span>
    </RowButton>
  )
}

/** Done or Archived under the open threads: a heading with its count over the threads, folded until opened. */
function FoldedGroup({
  id,
  title,
  icon,
  count,
  open,
  onToggle,
  children,
}: {
  id: string
  title: string
  icon: LucideIcon
  count: number
  open: boolean
  onToggle?: () => void
  children: React.ReactNode
}) {
  return (
    <>
      <SectionHead
        title={title}
        icon={icon}
        count={count}
        open={open}
        onToggle={onToggle ?? (() => {})}
        controls={id}
      />
      <Collapse open={open} id={id} className="task-list">
        {children}
      </Collapse>
    </>
  )
}

/** The foot of a bounded section: shows the rest of it, or only its newest threads again. */
function ShowMoreRow({ showAll, onToggle }: { showAll: boolean; onToggle: () => void }) {
  useLanguage()
  return (
    <Button
      variant="tree"
      aria-expanded={showAll}
      onClick={onToggle}
      className="h-[30px] min-h-[30px] gap-2 pl-2 pr-2 text-body leading-5 hover:bg-accent"
    >
      {showAll ? t('Show less') : t('Show more')}
      <ChevronDown className={`size-3.5 flex-none transition-transform${showAll ? ' rotate-180' : ''}`} />
    </Button>
  )
}
