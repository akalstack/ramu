import { Button } from '@/components/desktop-button'
import { CheckCheck, MessageCircle, Pin, Plus } from '@/icons'
import { NO_PROJECT } from '@ramu/shared/types'
import { DropOverlay } from '@/components/drop-overlay'
import { t, useLanguage } from '../i18n'
import { useWorkspace } from '../workspace/workspace'
import { useAddProject } from '../workspace/addProject'
import { useHost } from '../workspace/HostProvider'
import { Collapse } from './projects/Collapse'
import { ICON_BUTTON_CLASS, pinnedFirst } from './projects/constants'
import { useFolderDrop } from './projects/dnd'
import { ProjectGroup } from './projects/ProjectGroup'
import { SectionHead } from './projects/SectionHead'
import { DoneThreadList } from './projects/OlderDoneRow'
import { TaskRow } from './projects/TaskRow'
import { sectionRows } from './projects/ThreadList'
import { ThreadSelectionScope } from './projects/ThreadSelectionBar'
import { sidebarProjectId, sidebarThreads } from './projects/threadLists'
import { useSharedSidebarSection, useSidebarExpansion } from './projects/sidebarExpansion'
import { ThreadPreviewList, useThreadPreview } from './projects/ThreadPreviewList'

/**
 * The sidebar beside an open thread or project: that project's row and menu, its pinned, open and finished threads.
 * Every project's threads are in Work → Threads, so moving between projects happens there and in the project switcher.
 */
export function ProjectSidebar() {
  useLanguage()
  const ws = useWorkspace()
  const host = useHost()
  const tree = useSidebarExpansion(host.id)
  const doneSection = useSharedSidebarSection('section:done')
  const folders = useFolderDrop(useAddProject())
  const projectId = sidebarProjectId(ws)
  const project = ws.projects.find((entry) => entry.id === projectId)
  const { active, done } = sidebarThreads(ws.tasks.filter((task) => task.projectId === projectId))
  const pinned = active.filter((task) => task.pinnedAt).sort(pinnedFirst)
  const loosePreview = useThreadPreview(host.id, ws.tasks, NO_PROJECT, Infinity, ws.ui.activeTaskId)
  const showPinned = tree.isExpanded('section:pinned')
  const showChats = tree.isExpanded('section:chats')

  return (
    <div
      className="panel p-[2px_8px_16px] tasks-panel relative"
      aria-label={project ? project.name : t('Threads')}
      onDragOver={folders.onDragOver}
      onDragLeave={folders.onDragLeave}
      onDrop={folders.onDrop}
    >
      {folders.folderOver && <DropOverlay label={t('Drop to add as a project')} />}
      <ThreadSelectionScope>
        {pinned.length > 0 && (
          <>
            <SectionHead
              title={t('Pinned')}
              icon={Pin}
              open={showPinned}
              onToggle={() => tree.setExpanded('section:pinned', !showPinned)}
              controls="pinned-chats"
            />
            <Collapse open={showPinned} id="pinned-chats" className="task-list flex flex-col gap-0.5">
              {pinned.map((task) => (
                <TaskRow key={task.id} task={task} hidePin />
              ))}
            </Collapse>
          </>
        )}
        {project ? (
          <ProjectGroup project={project} />
        ) : (
          <>
            <SectionHead
              title={t('Threads')}
              icon={MessageCircle}
              open={showChats}
              onToggle={() => tree.setExpanded('section:chats', !showChats)}
              controls="loose-chats"
            >
              <Button
                variant="ghost"
                size="icon-xs"
                className={ICON_BUTTON_CLASS}
                aria-label={t('New thread without a project')}
                onClick={() => ws.newTask(NO_PROJECT)}
              >
                <Plus size={14} />
              </Button>
            </SectionHead>
            <Collapse open={showChats} id="loose-chats" className="flex flex-col gap-0.5">
              <ThreadPreviewList preview={loosePreview} />
            </Collapse>
          </>
        )}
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
                  <TaskRow task={task} />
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
