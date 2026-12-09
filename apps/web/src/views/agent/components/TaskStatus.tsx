import { useContext } from 'react'
import { t, useLanguage } from '../../../i18n'
import { Bot, CircleCheck, CircleSlash, CircleX, Clock, SquareTerminal } from '@/icons'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { providerName } from '../../../chat/AgentControls'
import type { AgentTask } from '@ramu/shared/types'
import { helperModelLabel, helperRole } from '@ramu/shared/chat/helperPresentation'
import { formatDuration } from '../lib/format'
import { ThreadProvider } from '../lib/threadAgents'

/** Display name of each sub-agent status. */
export const TASK_STATUS: Record<AgentTask['status'], string> = {
  running: 'Running',
  completed: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
}

/** The icon for a sub-agent status. */
export function TaskStatusIcon({ status, active = true }: { status: AgentTask['status']; active?: boolean }) {
  useLanguage()
  if (status === 'running' && !active) return <Clock size={14} aria-hidden="true" />
  // A working helper says so in words that shimmer, as tool rows do; no spinner beside them.
  if (status === 'running') return null
  if (status === 'completed') return <CircleCheck size={14} className="task-status completed" aria-hidden="true" />
  if (status === 'failed') return <CircleX size={14} className="task-status failed" aria-hidden="true" />
  return <CircleSlash size={14} className="task-status stopped" aria-hidden="true" />
}

/**
 * The small tag beside a helper's name that says what it is: Sub-agent · Explore, or Command.
 * One card design serves them all; this is what tells them apart.
 */
export function RoleTag({ task }: { task: Pick<AgentTask, 'taskType' | 'agentType'> }) {
  useLanguage()
  const { label, detail } = helperRole(task)
  return (
    <span className="flex-none rounded-(--radius-s) bg-fill px-1.5 text-caption leading-[18px] text-muted-foreground">
      {t(label)}
      {detail ? ` · ${t(detail)}` : ''}
    </span>
  )
}

/** The model and effort a helper runs on, muted beside its name; nothing while its provider has not said. */
export function ModelTag({ task }: { task: Pick<AgentTask, 'name' | 'model' | 'effort'> }) {
  useLanguage()
  const label = helperModelLabel(task, t)
  return label ? (
    <span className="min-w-0 flex-[0_1_auto] truncate text-caption text-muted-foreground">{label}</span>
  ) : null
}

/** A helper's tile: its model's logo, a terminal for a background command, or a generic agent. */
export function HelperIcon({ task }: { task?: Pick<AgentTask, 'taskType' | 'provider'> }) {
  const threadProvider = useContext(ThreadProvider)
  const provider = task?.provider ?? threadProvider
  return (
    <span
      className="grid size-7 flex-none place-items-center rounded-(--radius-s) bg-accent text-muted-foreground"
      aria-hidden="true"
    >
      {task?.taskType === 'local_bash' ? (
        <SquareTerminal size={15} />
      ) : provider ? (
        <ProviderIcon provider={provider} size={14} />
      ) : (
        <Bot size={15} />
      )}
    </span>
  )
}

/** Where and on what it runs, and for how long: no tool or token counts, as the thread's own turns show none. */
export function taskMeta(task: AgentTask, status: AgentTask['status']): string {
  const duration =
    task.durationMs ??
    (task.startedAt && (task.endedAt ?? (status === 'running' ? Date.now() : undefined))
      ? (task.endedAt ?? Date.now()) - task.startedAt
      : undefined)
  return [
    task.provider ? providerName(task.provider) : undefined,
    helperModelLabel(task, t),
    task.background ? t('Background') : undefined,
    duration ? formatDuration(duration) : undefined,
  ]
    .filter(Boolean)
    .join(' · ')
}
