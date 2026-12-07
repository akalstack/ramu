import { Button } from '@/components/desktop-button'
import {
  Archive,
  CheckCheck,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  Clock,
  Eye,
  GitMerge,
  LoaderCircle,
  Pin,
  X,
  type LucideIcon,
} from '@/icons'
import { BOARD_LABELS, boardColumns, type BoardColumn } from '@ramu/shared/chat/threadLifecycle'
import { listedThreads } from '@ramu/shared/threadList'
import { oneAgentForAll, THREAD_STATE_LABELS, type HostThread, type ThreadStateKey } from '@ramu/shared/workThreads'
import type { Task } from '@ramu/shared/types'
import { DropOverlay } from '@/components/drop-overlay'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { useAddProject } from '../workspace/addProject'
import { useHost } from '../workspace/HostProvider'
import { useScopedHosts } from '../workspace/computers'
import { MergedRow, useHostThreads, type HostThreads } from '../work/hostThreads'
import { Collapse } from './projects/Collapse'
import { useFolderDrop } from './projects/dnd'
import { SectionHead } from './projects/SectionHead'
import { DoneThreadList } from './projects/OlderDoneRow'
import type { ThreadListRow } from './projects/ThreadList'
import { ThreadSelectionScope } from './projects/ThreadSelectionBar'
import { sidebarSections, type SidebarSection } from './projects/threadLists'
import { useSharedSidebarSection, useSidebarExpansion } from './projects/sidebarExpansion'
import { selectTopic, useRamuTopics, useSelectedTopic } from '../ramu/topics'
import { clearThreadFilters, isFiltered, useThreadFilters } from './threadFilters'
import { useHostsIdentities } from '../workspace/identities'
import { BoardRow } from './ThreadBoard'

/** How many threads Ready for review and Idle list before Show more. */
const SIDEBAR_THREAD_LIMIT = 10

const ICONS: Record<SidebarSection['key'], LucideIcon> = {
  pinned: Pin,
  'needs-you': CircleAlert,
  working: LoaderCircle,
  review: Eye,
  idle: Circle,
}
const BOARD_ICONS: Record<BoardColumn, LucideIcon> = {
  queued: Circle,
  running: LoaderCircle,
  waiting: Clock,
  verified: CircleCheck,
  delivered: GitMerge,
}
const LABELS: Record<SidebarSection['key'], string> = { pinned: 'Pinned', ...THREAD_STATE_LABELS }
// Pinned keeps the key it had when it was the sidebar's only shared section, so a closed Pinned stays closed.
const sectionKey = (key: SidebarSection['key']) => (key === 'pinned' ? 'section:pinned' : `section:state:${key}`)

/**
 * The Threads section's one thread list: every thread on the hosts the host filter shows, with or without a project,
 * by what it needs (Needs you, Working, Ready for review, Idle), then the finished ones folded under Done. The filter
 * chips above it choose the state (Active, Done, Archived or All), the project and the host. Each row names its
 * project and branch, and its host when there is more than one; a row from another host acts through that host.
 */
export function ThreadSidebar() {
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
  // Beside one of Ramu's topics the list follows it, on the host the topic lives on, until its chip is cleared.
  const topicId = useSelectedTopic(host.id)
  const topic = useRamuTopics(host.id, !!topicId && host.status !== 'offline').data?.find(
    (entry) => entry.id === topicId,
  )
  const identitiesOf = useHostsIdentities(all.map((source) => source.host))
  const identityOf = (source: HostThreads, task: Task) =>
    identitiesOf(source.host)?.projects.find((entry) => entry.projectId === task.projectId)?.identityId
  const sources = (topic ? all.filter((source) => source.host === host.id) : all).map((source) =>
    filters.identity === null
      ? source
      : { ...source, tasks: source.tasks.filter((task) => identityOf(source, task) === filters.identity) },
  )
  const listed = listedThreads(sources, filters, topic ?? null)
  const sourceOf = new Map<string, HostThreads>()
  for (const source of sources) for (const task of source.tasks) sourceOf.set(task.id, source)
  const showAll = (key: ThreadStateKey) => !tree.isExpanded(`preview:state:${key}`)
  const folded = (taskId: string) => !tree.isExpanded(`subthreads:${taskId}`)
  const tasks = (threads: HostThread[]) => threads.map((thread) => thread.task)
  const { sections, earlierRuns } = sidebarSections(tasks(listed.active), {
    limit: SIDEBAR_THREAD_LIMIT,
    expanded: showAll,
    folded,
    activeId: ws.ui.activeTaskId,
    unread: ws.unread,
  })
  // One agent on every thread would put the same mark on every row.
  const hideAgents = oneAgentForAll(sources.flatMap((source) => source.tasks))
  const showActive = filters.status === 'active' || filters.status === 'all'
  const showDone = filters.status !== 'archived'
  const showArchived = filters.status === 'archived' || filters.status === 'all'
  const row = (task: Task, extra: Omit<Parameters<typeof MergedRow>[0], 'task' | 'source'> = {}) => {
    const source = sourceOf.get(task.id)
    return source ? <MergedRow task={task} source={source} hideAgents={hideAgents} {...extra} /> : null
  }
  const rowsOf = (threads: HostThread[]): ThreadListRow[] =>
    threads.map(({ host: owner, task }) => ({ key: `${owner}:${task.id}`, taskId: task.id, render: () => row(task) }))
  // Older finished threads are read from each host a page at a time.
  const pagers = sources.flatMap((source) => (source.store ? [source.store] : []))
  const filtered = isFiltered(filters)
  const empty =
    (!showActive || !listed.active.length) &&
    (!showDone || !listed.done.length) &&
    (!showArchived || !listed.archived.length)

  return (
    <div
      className="panel p-[2px_8px_16px] tasks-panel relative"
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
          <div className="muted text-muted-foreground small text-caption empty-tasks flex flex-col items-start gap-1 px-2 py-1">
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
          sections.map((section) => {
            const open = tree.isExpanded(sectionKey(section.key))
            const id = `threads-${section.key}`
            const capped = section.key === 'review' || section.key === 'idle'
            const expanded = capped && showAll(section.key as ThreadStateKey)
            const roots = section.rows.filter((entry) => entry.depth === 0).length
            return (
              <div key={section.key}>
                <SectionHead
                  title={t(LABELS[section.key])}
                  icon={ICONS[section.key]}
                  count={section.total}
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
                  {capped && (section.hidden > 0 || (expanded && roots > SIDEBAR_THREAD_LIMIT)) && (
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
