import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { ProjectIcon } from '@/components/project-icon'
import { Row } from '@/components/list-row'
import { ChevronRight, Folder, Plus } from '@/icons'
import { t } from '../i18n'
import { ICON_BUTTON_CLASS } from '../sidebar/projects/constants'

/**
 * A project group's heading: the project's own icon where a folder stood, swapped for a chevron on hover and focus and
 * for good while the group is folded, so folding stays readable; and a "+" at its right edge that starts a thread in
 * that project. The "+" is a sibling of the fold button, never inside it, so pressing it does not fold the group.
 * `onNewThread` is absent for a group with no project to start in, which gets no "+".
 */
export function ProjectFolderHead({
  name,
  detail,
  project,
  shown,
  onToggle,
  onNewThread,
}: {
  name: string
  /** What tells it from another group of the same name: its hosts, repository or folder. */
  detail?: string
  /** The project whose icon leads; none for a group outside any project, which keeps a folder. */
  project?: { id: string; name: string }
  shown: boolean
  onToggle: () => void
  onNewThread?: () => void
}) {
  const label = t('New thread in {0}', { 0: detail ? `${name} · ${detail}` : name })
  // The mark steps aside for the chevron while hovered or focused, and stays aside while the group is folded.
  const markAside = 'group-hover/folder:opacity-0 group-focus-within/folder:opacity-0'
  const chevronIn = 'group-hover/folder:opacity-100 group-focus-within/folder:opacity-100'
  return (
    <div className="group/folder relative">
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
        reason={detail}
        tooltip={detail}
        aria-expanded={shown}
        className={cn('hover:bg-(--row-hover) [&_.row-title]:text-muted-foreground', onNewThread && 'pr-8')}
        onClick={onToggle}
      />
      {onNewThread && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={cn(
            ICON_BUTTON_CLASS,
            // Where there is no hover the button is always there; elsewhere it shows on hover and keyboard focus.
            'absolute top-1/2 right-0 -translate-y-1/2 opacity-0 transition-opacity focus-visible:opacity-100 group-hover/folder:opacity-100 group-focus-within/folder:opacity-100 [@media(hover:none)]:opacity-100',
          )}
          aria-label={label}
          title={label}
          onClick={onNewThread}
        >
          <Plus size={14} />
        </Button>
      )}
    </div>
  )
}
