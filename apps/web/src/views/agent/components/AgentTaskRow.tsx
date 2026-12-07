import { useContext } from 'react'
import {
  helperActions,
  helperActive,
  helperElapsed,
  helperResult,
  helperRole,
  helperStatusLabel,
  reportPreview,
} from '@ramu/shared/chat/helperPresentation'
import { effectiveStatus } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { cn } from 'cn'
import { useHostConnection } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { Button } from '@/components/desktop-button'
import { Bot, ChevronRight, Square, SquareTerminal } from '@/icons'
import { providerName } from '../../../chat/AgentControls'
import { ActivityText } from '../../../chat/ActivityText'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { modelDisplayName } from '../../../models/ModelSets'
import { formatDuration } from '../lib/format'
import { useElapsed } from '../hooks/useElapsed'
import { taskMeta } from './TaskStatus'
import { ThreadProvider } from '../lib/threadAgents'
import { ICON_BUTTON_CLASS } from '../styles'

/** The dot on a helper's avatar: pulsing while it works, amber while it waits on the person, then how it ended. */
const STATUS_DOT: Record<AgentTask['status'] | 'waiting', string> = {
  running: '[background:var(--accent)] motion-safe:[animation:pulse_1.6s_ease-in-out_infinite]',
  waiting: '[background:var(--need)]',
  completed: '[background:var(--ok)]',
  failed: '[background:var(--bad)]',
  stopped: '[background:var(--text-2)]',
}

/** A helper's avatar: its model's logo, a terminal for a background command, or a generic agent, with its status dot. */
export function HelperAvatar({
  task,
  status,
  className,
}: {
  task: Pick<AgentTask, 'taskType' | 'provider' | 'waitingFor'>
  /** Absent when the avatar sits in a stack whose line already says how the agents stand. */
  status?: AgentTask['status']
  className?: string
}) {
  const threadProvider = useContext(ThreadProvider)
  const provider = task.provider ?? threadProvider
  return (
    // No ring painted in a guessed colour: the fill is see-through, so the status dot gets a circle cut out under it
    // (its radius plus a 1.5px gap) and the gap shows whatever is behind the row, a hover included.
    <span
      className={cn(
        'relative grid size-5 flex-none place-items-center rounded-full bg-accent text-muted-foreground',
        status && '[mask-image:radial-gradient(circle_at_18px_18px,transparent_5.5px,#000_6px)]',
        className,
      )}
      aria-hidden="true"
    >
      {task.taskType === 'local_bash' ? (
        <SquareTerminal size={11} />
      ) : provider ? (
        <ProviderIcon provider={provider} size={11} />
      ) : (
        <Bot size={11} />
      )}
      {status && (
        <span
          className={`absolute -right-0.5 -bottom-0.5 size-2 rounded-full ${STATUS_DOT[status === 'running' && task.waitingFor === 'input' ? 'waiting' : status]}`}
        />
      )}
    </span>
  )
}

/**
 * A helper as one quiet line, in the transcript where the main agent started it and in the agents panel: its avatar
 * with a status dot, its name, what it is doing or came back with, how long it has run, and Stop while it works. The
 * rest (host, model, effort, changes, fallbacks) is in the row's tooltip and its own panel. `wrap` lets a long name and
 * result take a second line, for the panel's narrow column.
 */
export function AgentTaskRow({
  task,
  live,
  onOpen,
  onStop,
  readOnly = false,
  wrap = false,
}: {
  task: AgentTask
  live: boolean
  onOpen: () => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  wrap?: boolean
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const actions = helperActions(task, !offline)
  const status = effectiveStatus(task, live)
  const working = !offline && helperActive(task)
  useElapsed(task.startedAt, working)
  const elapsed = offline && helperActive(task) ? (task.durationMs ?? null) : helperElapsed(task, Date.now())
  const waiting = working && !!task.waitingFor
  const result = helperResult(task)
  // While it works: what it is doing, unless it waits on someone. Once ended: what it came back with, else how it ended.
  const detail =
    status === 'running'
      ? waiting
        ? translate(helperStatusLabel(task))
        : reportPreview(task.summary ?? '') || translate(helperStatusLabel(task))
      : result || translate(status === 'completed' ? 'Finished' : helperStatusLabel(task))
  const { role, detail: kind } = helperRole(task)
  // A run of agents already says they are agents; only a type (Explore) or another kind of helper is named.
  const tag = role === 'subagent' ? kind : translate(helperRole(task).label)
  const tooltip = [
    task.name,
    `${offline ? `${translate('Last known')} · ` : ''}${translate(helperStatusLabel(task))}`,
    taskMeta(task, status),
    task.steps?.length
      ? `${task.steps.map((step) => `${providerName(step.provider)}${step.model ? ` ${modelDisplayName(step.model)}` : ''}`).join(' → ')} · ${task.steps.at(-1)!.reason}`
      : '',
    result,
  ]
    .filter(Boolean)
    .join('\n')
  const tone = status === 'failed' ? 'text-bad' : waiting ? 'text-need' : 'text-muted-foreground'
  return (
    <div className="agent-task-row group/agent relative flex min-w-0 items-start rounded-(--radius-s) hover:bg-hover">
      <Button
        variant="ghost"
        type="button"
        className={cn(
          'h-auto min-h-7 min-w-0 flex-1 justify-start gap-2 rounded-(--radius-s) px-1.5 py-1 text-left text-control font-normal whitespace-normal hover:bg-transparent',
          actions.canStop && !readOnly && 'pr-8',
          wrap ? 'items-start' : 'items-center',
        )}
        aria-label={translate('Open agent {0}', { '0': task.name })}
        title={tooltip}
        onClick={onOpen}
      >
        <HelperAvatar task={task} status={status} className={wrap ? 'mt-px' : undefined} />
        <span className={cn('flex min-w-0 flex-1', wrap ? 'flex-col gap-0.5' : 'items-baseline gap-2 overflow-hidden')}>
          <span className={cn('flex min-w-0 items-baseline gap-1.5', !wrap && 'max-w-[60%] flex-none')}>
            <span className={cn('min-w-0 font-medium text-foreground', wrap ? 'line-clamp-2' : 'truncate')}>
              {task.name}
            </span>
            {tag && <span className="flex-none text-caption text-muted-foreground">{tag}</span>}
          </span>
          <span className={cn('min-w-0 text-caption', tone, wrap ? 'line-clamp-2' : 'flex-1 truncate')}>
            <ActivityText active={status === 'running' && working && !waiting}>
              {offline && status === 'running' ? `${translate('Last known')} · ` : ''}
              {detail}
            </ActivityText>
          </span>
        </span>
        {elapsed !== null && elapsed > 0 && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums">{formatDuration(elapsed)}</span>
        )}
        <ChevronRight
          size={13}
          className={cn(
            'flex-none text-muted-foreground opacity-0 [transition:opacity_0.15s_var(--ease)] group-hover/agent:opacity-100',
            wrap && 'mt-0.5',
          )}
          aria-hidden="true"
        />
      </Button>
      {actions.canStop && !readOnly && (
        <Button
          variant="ghost"
          size="icon-xs"
          className={`${ICON_BUTTON_CLASS} absolute top-1 right-1 text-muted-foreground`}
          aria-label={translate('Stop agent {0}', { '0': task.name })}
          title={translate('Stop this agent')}
          onClick={() => onStop(task)}
        >
          <Square size={11} />
        </Button>
      )}
    </div>
  )
}
