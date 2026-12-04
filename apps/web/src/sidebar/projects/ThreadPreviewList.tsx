import type { Ref } from 'react'
import { ChevronDown } from '@/icons'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../../i18n'
import { TaskRow } from './TaskRow'
import { projectThreadPreview } from './threadLists'
import { useWorkspaceOf } from '../../workspace/workspace'
import { useSidebarExpansion } from './sidebarExpansion'

/** How many threads each group previews when every host shares the sidebar. */
export const EMBEDDED_THREAD_LIMIT = 5

/** How many threads a project on one host lists before Show more. */
export const PROJECT_THREAD_LIMIT = 10

/** A bounded thread list whose Show more survives the sidebar remounting when another host comes on screen. */
export function useThreadPreview(
  host: string,
  tasks: Task[],
  projectId: string,
  limit: number,
  activeId?: string | null,
) {
  const tree = useSidebarExpansion(host)
  const key = `preview:${projectId}`
  const showAll = !tree.isExpanded(key)
  const unread = useWorkspaceOf(host)?.unread
  return {
    ...projectThreadPreview(tasks, projectId, limit, showAll, activeId, unread),
    // Done and pinned threads are listed in their own sections, so an empty list is not an empty project.
    elsewhere: tasks.some((task) => task.projectId === projectId && task.status !== 'archived'),
    showAll,
    toggle: () => tree.setExpanded(key, showAll),
  }
}

/** The threads under a project or a host's projectless group, the same on the host on screen and on every other. */
export function ThreadPreviewList({
  preview,
  nested = false,
  ref,
}: {
  preview: ReturnType<typeof useThreadPreview>
  /** Under a project's row, so titles start where its name does. */
  nested?: boolean
  ref?: Ref<HTMLDivElement>
}) {
  useLanguage()
  return (
    <div ref={ref} className="task-list relative flex flex-col gap-0.5 pt-1.5">
      {preview.tasks.length === 0 && (
        <div
          className={`muted text-muted-foreground small text-caption empty-tasks py-1 pr-2.5 ${nested ? 'pl-[31px]' : 'pl-2'}`}
        >
          {preview.elsewhere ? t('No open threads here') : t('No threads yet')}
        </div>
      )}
      {preview.tasks.map((task) => (
        <TaskRow key={task.id} task={task} nested={nested} earlierRuns={preview.earlierRuns[task.id]} />
      ))}
      {preview.hasMore && <ShowMoreRow nested={nested} showAll={preview.showAll} onToggle={preview.toggle} />}
    </div>
  )
}

/** The foot of a bounded thread list: shows the rest of it, or only its newest threads again. */
export function ShowMoreRow({
  nested = false,
  showAll,
  onToggle,
}: {
  nested?: boolean
  showAll: boolean
  onToggle: () => void
}) {
  useLanguage()
  return (
    <Button
      variant="tree"
      aria-expanded={showAll}
      onClick={onToggle}
      className={`h-[30px] min-h-[30px] gap-2 ${nested ? 'pl-[31px]' : 'pl-2'} pr-2 text-body leading-5 hover:bg-accent`}
    >
      {showAll ? t('Show less') : t('Show more')}
      <ChevronDown className={`size-3.5 flex-none transition-transform${showAll ? ' rotate-180' : ''}`} />
    </Button>
  )
}
