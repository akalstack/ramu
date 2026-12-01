import { useState } from 'react'
import { helperActive } from '@ramu/shared/chat/helperPresentation'
import { useHostConnection } from '../../../workspace/HostProvider'
import { Spinner } from '@/components/ui/spinner'
import { t as translate, useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Button } from '@/components/desktop-button'
import { Bot, ChevronRight } from 'lucide-react'
import { summarizeAgentStatuses } from '@ramu/shared/chat/ramuTools'
import { effectiveStatus } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { TASK_STATUS } from './TaskStatus'
import { AgentTaskCard } from './AgentTaskCard'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'

/** Many sub-agents at once: stacked avatars and one status line that opens into each agent's card. */
export function AgentGroup({
  tasks: allTasks,
  live,
  onOpen,
  onStop,
  readOnly = false,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (agentId: string) => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const [opened, setOpened] = useState(false)
  const tasks = allTasks.filter((task) => task.taskType !== 'advisor')
  if (!tasks.length) return null
  const statuses = tasks.map((task) => effectiveStatus(task, live))
  const running = !offline && tasks.some(helperActive)
  const failed = statuses.includes('failed')
  // Agents at work open the group, so what is running is in view, and so does one that failed, which needs a look. It
  // opens when they start, not only if they were already running when the row was drawn, and it stays open once it
  // has been, so cards being read do not fold away the moment the last agent finishes. A group that settled without
  // a failure before it was drawn stays a line. The person's own choice always wins.
  if ((running || failed) && !opened) setOpened(true)
  const open = chosen ?? (opened || running || failed)
  return (
    <Collapsible className="agent-group text-sm" open={open} onOpenChange={setChosen}>
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            className="h-auto w-full justify-start gap-3 rounded-(--radius-m) bg-raised px-3 py-2 text-sm font-normal hover:bg-fill"
          />
        }
      >
        <span className="flex flex-none items-center" aria-hidden="true">
          {tasks.slice(0, 3).map((task, index) => (
            <span
              key={task.agentId}
              className="grid size-6 place-items-center rounded-full bg-accent text-soft [box-shadow:0_0_0_2px_var(--raised)]"
              style={{ marginLeft: index === 0 ? 0 : -8 }}
            >
              {task.provider ? <ProviderIcon provider={task.provider} size={13} /> : <Bot size={13} />}
            </span>
          ))}
          {tasks.length > 3 && (
            <span
              className="grid size-6 place-items-center rounded-full bg-accent text-caption text-muted-foreground [box-shadow:0_0_0_2px_var(--raised)]"
              style={{ marginLeft: -8 }}
            >
              +{tasks.length - 3}
            </span>
          )}
        </span>
        <span className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-left">
          <span className="font-semibold text-foreground">{translate('{0} agents', { 0: tasks.length })}</span>
          <span className={`text-caption ${failed ? 'text-bad' : running ? 'text-brand' : 'text-muted-foreground'}`}>
            {offline ? `${translate('Last known')} · ` : ''}
            {summarizeAgentStatuses(statuses, (status) => translate(TASK_STATUS[status]).toLowerCase())}
          </span>
        </span>
        {running && <Spinner className="size-3.5 flex-none" aria-hidden="true" />}
        <ChevronRight
          size={14}
          className="caret flex-none text-muted-foreground [transition:transform_0.15s_var(--ease)] [[data-open]>_[data-slot='collapsible-trigger']_&]:[transform:rotate(90deg)]"
        />
      </CollapsibleTrigger>
      <CollapsibleContent className={TOOL_DISCLOSURE_PANEL_CLASS}>
        <div className="flex flex-col gap-1.5 pt-1.5">
          {tasks.map((task) => (
            <AgentTaskCard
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
