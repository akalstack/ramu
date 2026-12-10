import { useContext } from 'react'
import {
  helperActions,
  helperActive,
  helperElapsed,
  helperGlyph,
  helperModelLabel,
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
import { Bot, Square, SquareTerminal } from '@/icons'
import { Row } from '@/components/list-row'
import { StatusGlyph } from '@/components/status-glyph'
import { providerName } from '../../../chat/AgentControls'
import { ActivityText } from '../../../chat/ActivityText'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { modelDisplayName } from '../../../models/ModelSets'
import { formatDuration } from '../lib/format'
import { useElapsed } from '../hooks/useElapsed'
import { taskMeta } from './TaskStatus'
import { ThreadProvider } from '../lib/threadAgents'
import { ICON_BUTTON_CLASS } from '../styles'

/** The mark of what a helper runs on: its provider's logo, a terminal for a background command, or a generic agent. */
function HelperMark({ task }: { task: Pick<AgentTask, 'taskType' | 'provider'> }) {
  const threadProvider = useContext(ThreadProvider)
  const provider = task.provider ?? threadProvider
  return (
    <span className="grid size-3 flex-none place-items-center" aria-hidden="true">
      {task.taskType === 'local_bash' ? (
        <SquareTerminal size={12} />
      ) : provider ? (
        <ProviderIcon provider={provider} size={12} />
      ) : (
        <Bot size={12} />
      )}
    </span>
  )
}

/**
 * A helper as one Ramu row, in the transcript where the main agent started it and in the agents panel: its status glyph,
 * its name, what it is doing or came back with, then what it runs on (its provider's mark, type, model and effort) and
 * how long it has run. While it works, Stop takes the time's place under the pointer or keyboard focus, so the row never
 * shifts. The rest (provider, changes, fallbacks) is in the row's tooltip and its own panel. `wrap` puts the activity on
 * a second line, for the panel's narrow column.
 */
export function AgentTaskRow({
  task,
  live,
  onOpen,
  onStop,
  readOnly = false,
  wrap = false,
  showModel = true,
}: {
  task: AgentTask
  live: boolean
  onOpen: () => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  wrap?: boolean
  /** Off in a group whose line already names the one model every agent in it runs on. */
  showModel?: boolean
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
  // While it works: what it is doing, unless it waits on someone. A bare "Working" would only repeat the pulsing dot and
  // the ticking time, so a helper that has said nothing yet shows nothing. Once ended: what it came back with, else how
  // it ended.
  const detail =
    status === 'running'
      ? waiting
        ? translate(helperStatusLabel(task))
        : reportPreview(task.summary ?? '') || (offline ? translate(helperStatusLabel(task)) : '')
      : result || translate(status === 'completed' ? 'Finished' : helperStatusLabel(task))
  const { role, detail: kind } = helperRole(task)
  // A run of agents already says they are agents; only a type (Explore) or another kind of helper is named, then the
  // model and effort it runs on when its provider said.
  const tag = [
    role === 'subagent' ? kind : translate(helperRole(task).label),
    showModel ? helperModelLabel(task, translate) : '',
  ]
    .filter(Boolean)
    .join(' · ')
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
  const stoppable = actions.canStop && !readOnly
  const time = elapsed !== null && elapsed > 0 ? formatDuration(elapsed) : ''
  return (
    <div
      className={cn(
        'agent-task-row group/agent flex min-w-0 gap-1 rounded-(--radius-row) pr-1 hover:bg-hover',
        wrap ? 'items-start' : 'items-center',
      )}
    >
      <Row
        height="dense"
        lines={wrap ? 2 : 1}
        className="w-auto flex-1 bg-transparent hover:bg-transparent"
        lead={<StatusGlyph status={helperGlyph(task, status, offline)} size={12} label={null} />}
        title={<span className="font-medium">{task.name}</span>}
        reason={
          detail ? (
            <span className={tone}>
              <ActivityText active={status === 'running' && working && !waiting}>
                {offline && status === 'running' ? `${translate('Last known')} · ` : ''}
                {detail}
              </ActivityText>
            </span>
          ) : undefined
        }
        aside={
          <span className="flex max-w-40 min-w-0 items-center gap-1 text-(--text-3)">
            <HelperMark task={task} />
            {tag && <span className="min-w-0 truncate">{tag}</span>}
          </span>
        }
        aria-label={translate('Open agent {0}', { '0': task.name })}
        tooltip={tooltip}
        onClick={onOpen}
      />
      {/* Time and Stop share one slot: the time while the person reads, Stop once they reach for the row. */}
      {(time || stoppable) && (
        <span className={cn('grid min-w-8 flex-none justify-items-end', wrap && 'pt-1.5')}>
          {time && (
            <span
              className={cn(
                'col-start-1 row-start-1 self-center text-caption text-(--text-3) tabular-nums [transition:opacity_0.12s_var(--ease)]',
                stoppable && 'group-focus-within/agent:opacity-0 group-hover/agent:opacity-0',
              )}
            >
              {time}
            </span>
          )}
          {stoppable && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={cn(
                ICON_BUTTON_CLASS,
                'col-start-1 row-start-1 text-muted-foreground [transition:opacity_0.12s_var(--ease)]',
                time && 'opacity-0 group-focus-within/agent:opacity-100 group-hover/agent:opacity-100',
              )}
              aria-label={translate('Stop agent {0}', { '0': task.name })}
              title={translate('Stop this agent')}
              onClick={() => onStop(task)}
            >
              {/* Filled, as the composer's Stop is: an outlined square read as a checkbox. */}
              <Square size={10} fill="currentColor" strokeWidth={0} aria-hidden="true" />
            </Button>
          )}
        </span>
      )}
    </div>
  )
}
