import { destinationChoices, destinationNote, routineDestination } from '@ramu/shared/routineDestination'
import { isConversation } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Routine, type Task } from '@ramu/shared/types'
import { Combobox, type ComboboxOption } from '@/components/combobox'
import { ProjectIcon } from '@/components/project-icon'
import { ProjectMark } from '@/components/project-mark'
import { ThreadGlyph } from '@/icons'
import { t, useLanguage } from '../i18n'
import type { WorkspaceApi } from '../workspace/workspace'

/** The chat or thread a routine sends into: searched by name among the host's open ones, chats first. */
export function DestinationField({
  ws,
  routine,
  value,
  onPick,
}: {
  ws: Pick<WorkspaceApi, 'tasks' | 'projects'>
  /** The routine as the form has it, which says what its destination was when the host described it. */
  routine: Pick<Routine, 'targetTaskId' | 'destination'>
  value: string
  onPick: (task: Task) => void
}) {
  useLanguage()
  const { chats, threads } = destinationChoices(ws.tasks)
  const option = (task: Task, group: string): ComboboxOption => {
    const project = ws.projects.find((p) => p.id === task.projectId)
    const where = isConversation(task)
      ? task.channel!.inApp
        ? null
        : task.channel!.name
      : task.projectId === NO_PROJECT
        ? t('No repository')
        : project?.name
    return {
      value: task.id,
      label: task.title,
      detail: [where, task.doneAt ? t('Done') : null].filter(Boolean).join(' · ') || undefined,
      group,
      icon: isConversation(task) ? (
        <ProjectMark task={task} size={15} />
      ) : project ? (
        <ProjectIcon project={project} size={16} />
      ) : (
        <ThreadGlyph size={15} />
      ),
    }
  }
  const options = [
    ...chats.map((task) => option(task, t('Projects'))),
    ...threads.map((task) => option(task, t('Threads'))),
  ]
  const current = ws.tasks.find((task) => task.id === value)
  const destination = value ? routineDestination({ ...routine, targetTaskId: value }, current) : null
  // The chosen one stays named after it left the list, such as an archived or deleted chat.
  if (destination && !options.some((entry) => entry.value === value))
    options.unshift({ value, label: destination.title ?? t('Deleted project or thread') } as ComboboxOption)
  const note = destinationNote(destination)
  return (
    <div className="flex min-w-0 flex-col gap-[7px]">
      <Combobox
        label={t('Project or thread')}
        className="w-full"
        value={value}
        options={options}
        placeholder={options.length ? t('Choose a project or thread') : t('No projects or threads yet')}
        searchPlaceholder={t('Search projects and threads…')}
        onChange={(id) => {
          const task = ws.tasks.find((entry) => entry.id === id)
          if (task) onPick(task)
        }}
      />
      <p className="m-0 text-caption text-muted-foreground">
        {note ? (
          <span role="alert">{t(note)}</span>
        ) : (
          t('Each run sends the message there, with its agent and settings.')
        )}
      </p>
    </div>
  )
}
