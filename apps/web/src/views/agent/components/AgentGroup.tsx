import { useState } from 'react'
import { helperActive, helperGroupStartsOpen } from '@ramu/shared/chat/helperPresentation'
import { useHostConnection } from '../../../workspace/HostProvider'
import { Spinner } from '@/components/ui/spinner'
import { t as translate, useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/desktop-button'
import { ChevronRight } from '@/icons'
import { summarizeAgentStatuses } from '@ramu/shared/chat/ramuTools'
import { effectiveStatus } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { TASK_STATUS } from './TaskStatus'
import { AgentTaskRow, HelperAvatar } from './AgentTaskRow'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'

/**
 * Groups the person opened or closed, by thread and group, so the choice outlasts the row scrolling out of the
 * virtualized transcript. It lasts while the app runs.
 */
const chosenOpen = new Map<string, boolean>()

/**
 * Several sub-agents started together: one quiet line with their avatars, how many and how they stand, closed at
 * first so the conversation stays in view; it opens into one line per agent.
 */
export function AgentGroup({
  tasks: allTasks,
  live,
  onOpen,
  onStop,
  readOnly = false,
  memoryKey,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (agentId: string) => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  /** Names this group within the app's run, to remember whether the person opened it. */
  memoryKey: string
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const tasks = allTasks.filter((task) => task.taskType !== 'advisor')
  const [open, setOpen] = useState(() => chosenOpen.get(memoryKey) ?? helperGroupStartsOpen(tasks))
  if (!tasks.length) return null
  const statuses = tasks.map((task) => effectiveStatus(task, live))
  const running = !offline && tasks.some(helperActive)
  const failed = statuses.includes('failed')
  const waiting = !offline && tasks.some((task) => helperActive(task) && task.waitingFor === 'input')
  const summary = summarizeAgentStatuses(statuses, (status) => translate(TASK_STATUS[status]).toLowerCase())
  return (
    <Collapsible
      className="agent-group text-control"
      open={open}
      onOpenChange={(next) => {
        chosenOpen.set(memoryKey, next)
        setOpen(next)
      }}
    >
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            className="h-auto min-h-7 w-full justify-start gap-2 rounded-(--radius-s) px-1.5 py-1 text-control font-normal text-muted-foreground hover:bg-hover hover:text-soft"
          />
        }
      >
        <span className="flex flex-none items-center" aria-hidden="true">
          {tasks.slice(0, 3).map((task, index) => (
            <HelperAvatar key={task.agentId} task={task} className={index ? '-ml-1.5' : undefined} />
          ))}
          {tasks.length > 3 && (
            <span className="-ml-1.5 grid size-5 place-items-center rounded-full bg-accent text-micro text-muted-foreground [box-shadow:0_0_0_2px_var(--background)]">
              +{tasks.length - 3}
            </span>
          )}
        </span>
        <span className="flex-none font-medium text-soft">{translate('{0} agents', { 0: tasks.length })}</span>
        <span
          className={`min-w-0 truncate text-caption ${failed ? 'text-bad' : waiting ? 'text-warn' : running ? 'text-brand' : ''}`}
        >
          {offline ? `${translate('Last known')} · ` : ''}
          {waiting ? `${translate('Waiting for input')} · ` : ''}
          {summary}
        </span>
        <span className="flex-1" />
        {running && <Spinner className="size-3 flex-none" aria-hidden="true" />}
        <ChevronRight
          size={13}
          className="caret flex-none [transition:transform_0.15s_var(--ease)] [[data-open]>_[data-slot='collapsible-trigger']_&]:[transform:rotate(90deg)]"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className={TOOL_DISCLOSURE_PANEL_CLASS}>
        <div className="ml-3 flex flex-col [border-left:1px_solid_var(--line)] pl-1.5">
          {tasks.map((task) => (
            <AgentTaskRow
              key={task.agentId}
              task={task}
              live={live}
              onOpen={() => onOpen(task.agentId)}
              onStop={onStop}
              readOnly={readOnly}
            />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
