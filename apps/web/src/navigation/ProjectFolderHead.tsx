import type { KeyboardEvent, MouseEvent } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ProjectIcon } from '@/components/project-icon'
import { Row } from '@/components/list-row'
import { ChevronRight, Ellipsis, Folder, Plus } from '@/icons'
import { t } from '../i18n'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'

/**
 * A project group's heading: the project's own icon where a folder stood, swapped for a chevron on hover and focus and
 * for good while the group is folded, so folding stays readable; and a "+" at its right edge that starts a thread in
 * that project, after a "⋯" with the project's own menu, which a right-click opens too. Both are siblings of the fold
 * button, never inside it, so pressing one does not fold the group. They sit where the rows below have their buttons.
 * `onNewThread` is absent for a group with no project to start in, and `menu` while its host can't take actions.
 */
export function ProjectFolderHead({
  name,
  project,
  shown,
  onToggle,
  onNewThread,
  menu,
}: {
  name: string
  /** The project whose icon leads; none for a group outside any project, which keeps a folder. */
  project?: { id: string; name: string }
  shown: boolean
  onToggle: () => void
  onNewThread?: () => void
  menu?: {
    open: boolean
    onContextMenu: (event: MouseEvent<HTMLElement>) => void
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => void
    openBelow: (element: HTMLElement) => void
  }
}) {
  const label = t('New thread in {0}', { 0: name })
  // The mark steps aside for the chevron while hovered or focused, and stays aside while the group is folded.
  const markAside = 'group-hover/folder:opacity-0 group-focus-within/folder:opacity-0'
  const chevronIn = 'group-hover/folder:opacity-100 group-focus-within/folder:opacity-100'
  return (
    <div className="group/folder relative" onContextMenu={menu?.onContextMenu} onKeyDown={menu?.onKeyDown}>
      <Row
        height="nav"
        lead={
          <span className="relative grid size-full place-items-center">
            <span className={cn('flex items-center transition-opacity', markAside, !shown && 'opacity-0')}>
              {project ? (
                <ProjectIcon project={project} size={15} className="flex-none" />
              ) : (
                <Folder size={15} aria-hidden />
              )}
            </span>
            <ChevronRight
              size={14}
              aria-hidden
              className={cn(
                'absolute transition-[opacity,transform]',
                chevronIn,
                shown ? 'rotate-90 opacity-0' : 'opacity-100',
              )}
            />
          </span>
        }
        title={name}
        aria-expanded={shown}
        className={cn('hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground', (menu || onNewThread) && 'pr-15')}
        onClick={onToggle}
      />
      {(menu || onNewThread) && (
        // Where there is no hover the buttons are always there; elsewhere they show on hover, on keyboard focus and
        // while the menu is open.
        <span className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1 opacity-0 transition-opacity group-hover/folder:opacity-100 group-focus-within/folder:opacity-100 has-[[aria-expanded='true']]:opacity-100 [@media(hover:none)]:opacity-100 [&_>_button]:size-5">
          {menu && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-haspopup="menu"
              aria-expanded={menu.open}
              aria-label={t('Actions for {0}', { 0: name })}
              title={t('Project actions')}
              onClick={(event) => menu.openBelow(event.currentTarget)}
            >
              <Ellipsis size={14} />
            </Button>
          )}
          {onNewThread && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={label}
              title={label}
              onClick={onNewThread}
            >
              <Plus size={14} />
            </Button>
          )}
        </span>
      )}
    </div>
  )
}
