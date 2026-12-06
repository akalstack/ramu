import { Button } from '@/components/desktop-button'
import { CheckCheck, ChevronDown, Circle, CircleAlert, Eye, LoaderCircle, Pin, X, type LucideIcon } from '@/icons'
import { oneAgentForAll, threadsOfTopic, THREAD_STATE_LABELS, type ThreadStateKey } from '@ramu/shared/workThreads'
import { DropOverlay } from '@/components/drop-overlay'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { useAddProject } from '../workspace/addProject'
import { useHost } from '../workspace/HostProvider'
import { Collapse } from './projects/Collapse'
import { useFolderDrop } from './projects/dnd'
import { SectionHead } from './projects/SectionHead'
import { DoneThreadList } from './projects/OlderDoneRow'
import { TaskRow } from './projects/TaskRow'
import { sectionRows } from './projects/ThreadList'
import { ThreadSelectionScope } from './projects/ThreadSelectionBar'
import { sidebarSections, sidebarThreads, threadProjectName, type SidebarSection } from './projects/threadLists'
import { useSharedSidebarSection, useSidebarExpansion } from './projects/sidebarExpansion'
import { selectTopic, useRamuTopics, useSelectedTopic } from '../ramu/topics'

/** How many threads Ready for review and Idle list before Show more. */
const SIDEBAR_THREAD_LIMIT = 10

const ICONS: Record<SidebarSection['key'], LucideIcon> = {
  pinned: Pin,
  'needs-you': CircleAlert,
  working: LoaderCircle,
  review: Eye,
  idle: Circle,
}
const LABELS: Record<SidebarSection['key'], string> = { pinned: 'Pinned', ...THREAD_STATE_LABELS }
// Pinned keeps the key it had when it was the sidebar's only shared section, so a closed Pinned stays closed.
const sectionKey = (key: SidebarSection['key']) => (key === 'pinned' ? 'section:pinned' : `section:state:${key}`)

/**
 * The sidebar beside an open thread: every open thread on the host, whatever its project, by what it needs (as Work →
 * Threads lists them), then the finished ones. Each row names its project and branch; the open project's own actions
 * are in the title bar beside the project switcher.
 */
export function ThreadSidebar() {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const tree = useSidebarExpansion(host.id)
  const doneSection = useSharedSidebarSection('section:done')
  const folders = useFolderDrop(useAddProject())
  // The list follows Ramu's selection: the main chat lists every thread, a topic only the threads it started.
  const topicId = useSelectedTopic(host.id)
  const topic = useRamuTopics(host.id, !!topicId && host.status !== 'offline').data?.find(
    (entry) => entry.id === topicId,
  )
  const { active, done } = sidebarThreads(threadsOfTopic(ws.tasks, topic ?? null))
  const showAll = (key: ThreadStateKey) => !tree.isExpanded(`preview:state:${key}`)
  const folded = (taskId: string) => !tree.isExpanded(`subthreads:${taskId}`)
  const { sections, earlierRuns } = sidebarSections(active, {
    limit: SIDEBAR_THREAD_LIMIT,
    expanded: showAll,
    folded,
    activeId: ws.ui.activeTaskId,
    unread: ws.unread,
  })
  // One agent on every thread would put the same mark on every row.
  const hideAgents = oneAgentForAll([...active, ...done])
  const projectName = (projectId: string) => threadProjectName(ws.projects, projectId)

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
        {sections.length === 0 && done.length === 0 && (
          <div className="muted text-muted-foreground small text-caption empty-tasks px-2 py-1">
            {t('No threads yet')}
          </div>
        )}
        {sections.map((section) => {
          const open = tree.isExpanded(sectionKey(section.key))
          const id = `threads-${section.key}`
          const capped = section.key === 'review' || section.key === 'idle'
          const expanded = capped && showAll(section.key as ThreadStateKey)
          const roots = section.rows.filter((row) => row.depth === 0).length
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
                {section.rows.map((row) => (
                  <TaskRow
                    key={row.thread.id}
                    task={row.thread}
                    depth={row.depth}
                    projectName={projectName(row.thread.projectId)}
                    hideAgents={hideAgents}
                    hidePin={section.key === 'pinned'}
                    earlierRuns={earlierRuns[row.thread.id]}
                    subthreads={
                      row.descendants
                        ? {
                            count: row.descendants,
                            open: !folded(row.thread.id),
                            onToggle: () => tree.setExpanded(`subthreads:${row.thread.id}`, folded(row.thread.id)),
                          }
                        : undefined
                    }
                  />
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
        {done.length > 0 && (
          <>
            <SectionHead
              title={t('Done')}
              icon={CheckCheck}
              count={done.length}
              open={doneSection.open}
              onToggle={() => doneSection.setOpen(!doneSection.open)}
              controls="done-chats"
            />
            <Collapse open={doneSection.open} id="done-chats" className="task-list">
              {/* Only what this host has loaded; older finished threads are paged in Work → Threads → Done. */}
              <DoneThreadList
                rows={sectionRows([{ key: 'done', heading: null, items: done }], (task) => (
                  <TaskRow task={task} projectName={projectName(task.projectId)} hideAgents={hideAgents} />
                ))}
                hosts={[]}
              />
            </Collapse>
          </>
        )}
      </ThreadSelectionScope>
    </div>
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
