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
import { cn } from 'cn'

/** A 20px avatar the next one overlaps by 6px: its circle (centre 24px in, radius 10px) and a 2px gap are cut out. */
const COVERED = '[mask-image:radial-gradient(circle_at_24px_50%,transparent_12px,#000_12.5px)]'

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
  tasks,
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
            className="h-auto min-h-7 w-full justify-start gap-2 rounded-(--radius-s) px-1.5 py-1 text-control font-normal text-muted-foreground hover:bg-hover hover:text-muted-foreground"
          />
        }
      >
        <span className="flex flex-none items-center" aria-hidden="true">
          {/* The fills are see-through, so each covered avatar has the next one's circle (plus a 2px gap) cut out of
              it rather than a ring painted in a guessed background colour, which showed as a box on a hover. */}
          {tasks.slice(0, 3).map((task, index) => (
            <HelperAvatar
              key={task.agentId}
              task={task}
              className={cn(index && '-ml-1.5', (tasks.length > 3 || index < tasks.length - 1) && COVERED)}
            />
          ))}
          {tasks.length > 3 && (
            <span className="-ml-1.5 grid size-5 place-items-center rounded-full bg-accent text-micro text-muted-foreground">
              +{tasks.length - 3}
            </span>
          )}
        </span>
        <span className="flex-none font-medium text-muted-foreground">
          {translate('{0} agents', { 0: tasks.length })}
        </span>
        <span
          className={`min-w-0 truncate text-caption ${failed ? 'text-bad' : waiting ? 'text-need' : running ? 'text-brand' : ''}`}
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
