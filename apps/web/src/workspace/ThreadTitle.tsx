import { useCallback, type MouseEvent, type ReactNode } from 'react'
import { cn } from 'cn'
import { isConversation } from '@ramu/shared/chat/conversations'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { ProjectMark } from '@/components/project-mark'
import { ArrowLeft, ArrowUpRight, ChevronDown, PanelRight, ThreadGlyph, X } from '@/icons'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { t, useLanguage } from '../i18n'
import { Menu, useContextMenu, type MenuEntry } from '../Menu'
import { setSwitchSlot } from './besideThreads'
import { useComputers } from './computers'
import { useHost } from './HostProvider'
import { useOpenThreadMenu } from './threadMenu'
import { ThreadProgress } from './ThreadProgress'
import { ThreadSummary } from './ThreadSummary'
import { useThreadHeading } from './threadScreen'
import { useWorkspace } from './workspace'

/**
 * An open thread's header with its menu on right-click: the same menu, from `useThreadMenu`, as the thread's row in the
 * list, led by `first`.
 */
export function OpenThreadMenu({
  task,
  first = [],
  render,
}: {
  task: Task
  first?: MenuEntry[]
  render: (onContextMenu: (event: MouseEvent<HTMLElement>) => void, menu: () => MenuEntry[]) => ReactNode
}) {
  const menu = useOpenThreadMenu(task)
  // The same menu as the thread's row, under one quiet line of what the thread runs on while the summary has no room.
  const heading = useThreadHeading(task.id)
  const entries = () => [...(heading ? [{ key: 'about', heading }] : []), ...first, ...menu.entries()]
  const contextMenu = useContextMenu(isConversation(task) ? t('Project actions') : t('Thread actions'), entries)
  return (
    <>
      {render(contextMenu.onContextMenu, entries)}
      {contextMenu.menu}
      {menu.dialogs}
    </>
  )
}

/** The open thread's or project's name after the mark of which it is, which opens its menu. */
export function ThreadTitleMenu({ task, menu }: { task: Task; menu: () => MenuEntry[] }) {
  useLanguage()
  const project = isConversation(task)
  return (
    <Menu
      label={`${project ? t('Project') : t('Thread')}, ${task.title}`}
      align="start"
      items={menu}
      className="header-menu ghost no-drag h-(--action-size) min-w-0 max-w-full flex-initial justify-start gap-1 rounded-(--radius-s) border-transparent bg-transparent px-2 text-body font-medium text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover [-webkit-app-region:no-drag]"
      icon={
        <>
          {/* What it is, as the lists mark it. */}
          <span className="inline-flex flex-none" data-kind-mark={project ? 'project' : 'thread'}>
            {project ? (
              <ProjectMark task={task} size={14} aria-hidden="true" />
            ) : (
              <ThreadGlyph size={14} aria-hidden="true" />
            )}
          </span>
          <span className="min-w-0 truncate">{task.title}</span>
          <ChevronDown size={14} className="flex-none" aria-hidden="true" />
        </>
      }
    />
  )
}

/** What the header of a thread open beside its chat does outside that thread. */
export interface BesideActions {
  /** Back to the chat's list of threads. */
  back: () => void
  /** Gives the thread the whole window. */
  full: () => void
}

/** The title bar of a thread open beside its chat. */
export function BesideHeader({ taskId, actions }: { taskId: string; actions: BesideActions }) {
  useLanguage()
  const ws = useWorkspace()
  const { viewOnly } = useHostWriteAccess()
  const { id: host } = useHost()
  const computers = useComputers()?.computers ?? []
  const task = ws.task(taskId)
  const switcher = useCallback(
    (element: HTMLElement | null) => setSwitchSlot({ host, taskId }, element),
    [host, taskId],
  )
  const panel = ws.workspaceVisible(taskId)
  const icon =
    'ghost flex-none justify-center border-transparent bg-transparent p-0 text-muted-foreground size-(--action-size) hover:bg-hover hover:text-foreground'
  // In the list's place it leads back to the list; with the list beside it there is nothing to go back to, only to close.
  const back = (
    <Button
      variant="ghost"
      size="icon-sm"
      className={cn(icon, 'in-data-[list-place=both]:hidden')}
      aria-label={t('Back to threads')}
      title={t('Back to threads')}
      onClick={actions.back}
    >
      <ArrowLeft size={16} />
    </Button>
  )
  if (!task) return <div className="relative flex h-(--pane-bar-h) items-center px-2">{back}</div>
  // The panel's own bar names no host, and a thread of a linked one runs somewhere else than the chat beside it.
  const place =
    computers.length > 1 ? computers.find((computer) => computer.id === host && !computer.local)?.name : null
  return (
    <OpenThreadMenu
      task={task}
      render={(onContextMenu, menu) => (
        <div className="relative flex h-(--pane-bar-h) min-w-0 items-center gap-1 px-2" onContextMenu={onContextMenu}>
          {back}
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <ThreadTitleMenu task={task} menu={menu} />
            {place && <span className="min-w-0 max-w-32 flex-none truncate text-caption text-(--text-3)">{place}</span>}
          </div>
          <ThreadProgress task={task} readOnly={viewOnly} />
          <div ref={switcher} className="mx-1 flex flex-none empty:hidden" />
          <ThreadSummary taskId={taskId} />
          <Button
            variant="ghost"
            size="icon-sm"
            className={icon}
            aria-label={t("Show the thread's files and changes")}
            aria-expanded={panel}
            title={t("Show the thread's files and changes")}
            onClick={() => ws.toggleRightPanel(taskId)}
          >
            <PanelRight size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={icon}
            aria-label={t('Open in the main view')}
            title={t('Open in the main view')}
            onClick={actions.full}
          >
            <ArrowUpRight size={16} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(icon, 'hidden in-data-[list-place=both]:inline-flex')}
            aria-label={t('Close thread')}
            title={t('Close thread')}
            onClick={actions.back}
          >
            <X size={16} />
          </Button>
        </div>
      )}
    />
  )
}
