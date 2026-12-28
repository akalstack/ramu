import { useMemo } from 'react'
import { isConversation } from '@ramu/shared/chat/conversations'
import { terminalPlaces, type TerminalPlace } from '@ramu/shared/workspace/terminalPlaces'
import { Button } from '@/components/desktop-button'
import { ChevronDown, Plus } from '@/icons'
import { t } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useWorkspace, type WorkspaceApi } from './workspace'

/** Where a terminal opened in this conversation can run, the default first. */
export function terminalPlacesOf(
  ws: Pick<WorkspaceApi, 'task' | 'tasks' | 'projects' | 'bindings'>,
  taskId: string,
): TerminalPlace[] {
  const task = ws.task(taskId)
  return terminalPlaces({
    taskId,
    conversation: !!task && isConversation(task),
    tasks: ws.tasks,
    projects: ws.projects,
    bindings: ws.bindings[taskId] ?? [],
    context: task?.context,
  })
}

export function useTerminalPlaces(taskId: string): TerminalPlace[] {
  const ws = useWorkspace()
  const { task, tasks, projects, bindings } = ws
  return useMemo(
    () => terminalPlacesOf({ task, tasks, projects, bindings }, taskId),
    [task, tasks, projects, bindings, taskId],
  )
}

/** A place as people read it: Ramu's own words translated, a repository by its name. */
export const placeName = (place: TerminalPlace) => (place.own ? t(place.name) : place.name)

/** A place in a menu row: its name, then its folder in quiet text, or that the folder is not there now. */
export function PlaceText({ place }: { place: TerminalPlace }) {
  const path = place.missing ? t('Folder missing') : place.path
  return (
    <>
      <span className="max-w-48 flex-none truncate">{placeName(place)}</span>
      {path && (
        // Cut at its start: the end of a path is what tells two of them apart.
        <span className="ml-auto min-w-0 truncate text-caption text-(--text-3) [direction:rtl]">
          <bdi>{path}</bdi>
        </span>
      )}
    </>
  )
}

const placeEntries = (places: readonly TerminalPlace[], onOpen: (place: TerminalPlace) => void): MenuEntry[] =>
  places.flatMap((place, index): MenuEntry[] => [
    ...(place.group && place.group !== places[index - 1]?.group
      ? [{ key: `group:${place.group}`, heading: t(place.group) }]
      : []),
    {
      key: place.key,
      label: (
        <span className="flex min-w-0 flex-1 items-baseline gap-3">
          <PlaceText place={place} />
        </span>
      ),
      title: place.path,
      disabled: place.missing,
      pick: true,
      onSelect: () => onOpen(place),
    },
  ])

/** The arrow beside a Terminal button that lists where else one can open; nothing when there is only one place. */
export function TerminalPlaceMenu({
  places,
  onOpen,
  className,
  align = 'start',
}: {
  places: readonly TerminalPlace[]
  onOpen: (place: TerminalPlace) => void
  className?: string
  align?: 'start' | 'end'
}) {
  if (places.length < 2) return null
  return (
    <Menu
      label={t('Choose where the terminal opens')}
      icon={<ChevronDown size={12} />}
      variant="ghost"
      align={align}
      className={className}
      menuClassName="max-w-96"
      items={() => placeEntries(places, onOpen)}
    />
  )
}

/** New terminal in the default place at once, with the other places beside it. */
export function NewTerminalButton({
  places,
  onOpen,
}: {
  places: readonly TerminalPlace[]
  onOpen: (place: TerminalPlace) => void
}) {
  return (
    <span className="inline-flex flex-none items-center">
      <Button
        variant="ghost"
        size="icon-xs"
        className="ghost bg-transparent border-transparent hover:bg-hover icon size-(--action-size) flex-none justify-center small-icon terminal-add [&:hover:not(:disabled)]:text-foreground"
        aria-label={t('New terminal')}
        title={t('New terminal')}
        onClick={() => onOpen(places[0]!)}
      >
        <Plus size={15} />
      </Button>
      <TerminalPlaceMenu
        places={places}
        onOpen={onOpen}
        className="ghost bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground popup-open:bg-hover icon h-(--action-size) w-5 min-w-0 flex-none justify-center p-0"
      />
    </span>
  )
}
