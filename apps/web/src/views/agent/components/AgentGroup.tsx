import { useContext } from 'react'
import { helperActive, helperGlyph, helperGroupStartsOpen } from '@ramu/shared/chat/helperPresentation'
import { helperRunsOn, sharedRunsOn } from '@ramu/shared/chat/threadCard'
import type { StatusKind } from '@ramu/shared/tokens'
import { useHostConnection } from '../../../workspace/HostProvider'
import { t as translate, useLanguage } from '../../../i18n'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FoldPanel } from '../../../chat/FoldPanel'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { ChevronRight } from '@/icons'
import { effectiveStatus } from '@ramu/shared/chat/agentTasks'
import type { AgentTask } from '@ramu/shared/types'
import { AgentTaskRow } from './AgentTaskRow'
import { TOOL_DISCLOSURE_PANEL_CLASS } from '../styles'
import { useRememberedOpen } from '../lib/openRows'
import { ThreadProvider } from '../lib/threadAgents'
import { ModelPart } from '../../../chat/ModelMark'
import { ActivityText } from '../../../chat/ActivityText'
import { cn } from 'cn'
import { CARD_SURFACE } from '../../../chat/TranscriptRow'

/** The group line's counts, in the order a person acts on them: what waits on them, what works, then how the rest ended. */
const COUNTS: { glyph: StatusKind; label: string; tone: string }[] = [
  { glyph: 'needs-you', label: '{0} waiting', tone: 'text-need' },
  { glyph: 'running', label: '{0} working', tone: 'text-foreground' },
  { glyph: 'done', label: '{0} done', tone: '' },
  { glyph: 'failed', label: '{0} failed', tone: 'text-bad' },
  { glyph: 'idle', label: '{0} stopped', tone: '' },
]

/**
 * Several sub-agents started together: one quiet line that counts how they stand, each count behind its status glyph,
 * with the model named once when they all share it, closed at first so the conversation stays in view. It opens into
 * one row per agent, which carries the agent's own provider mark.
 */
export function AgentGroup({
  tasks,
  live,
  onOpen,
  onOpenNewTab,
  onStop,
  readOnly = false,
  memoryKey,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (agentId: string) => void
  onOpenNewTab?: (agentId: string) => void
  readOnly?: boolean
  onStop: (task: AgentTask) => void
  /** Names this group in the conversation, so it stays as the person left it. */
  memoryKey: string
}) {
  useLanguage()
  const threadProvider = useContext(ThreadProvider)
  const { offline } = useHostConnection()
  const [open, setOpen] = useRememberedOpen(memoryKey, helperGroupStartsOpen(tasks))
  if (!tasks.length) return null
  // Without the host a working agent is only last known: it still counts as working, under a still glyph.
  const glyphs = tasks.map((task) => helperGlyph(task, effectiveStatus(task, live), false))
  const counts = COUNTS.flatMap((count) => {
    const n = glyphs.filter((glyph) => glyph === count.glyph).length
    return n ? [{ ...count, n }] : []
  })
  const working = !offline && tasks.some((task) => helperActive(task) && !task.waitingFor)
  // A model every agent shares is said once here rather than on each row, where it ran into the row's activity.
  const shared = sharedRunsOn(tasks.map((task) => helperRunsOn(task, threadProvider, translate)))
  return (
    <Collapsible
      className={cn('agent-group p-1 text-control', CARD_SURFACE)}
      data-card=""
      open={open}
      onOpenChange={setOpen}
    >
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            className={cn(
              'justify-start gap-3 bg-clip-border py-0 text-control font-normal text-muted-foreground hover:bg-hover hover:text-muted-foreground',
              open
                ? 'h-7 min-h-7 w-full rounded-(--radius-row) px-2'
                : // Closed, the line is the whole card: it reaches over the card's room, so its words stay in place.
                  '-m-1 h-9 min-h-9 w-[calc(100%+8px)] rounded-[calc(var(--radius-m)-1px)] px-3 focus-visible:border-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
            )}
          />
        }
      >
        {offline && <span className="flex-none text-caption">{translate('Last known')}</span>}
        {counts.map((count) => (
          <span key={count.glyph} className={cn('flex flex-none items-center gap-1.5 text-caption', count.tone)}>
            <StatusGlyph status={offline && count.glyph === 'running' ? 'idle' : count.glyph} size={12} label={null} />
            {count.glyph === 'running' ? (
              <ActivityText active={working}>{translate(count.label, { 0: count.n })}</ActivityText>
            ) : (
              translate(count.label, { 0: count.n })
            )}
          </span>
        ))}
        {shared && <ModelPart runs={shared} />}
        <span className="flex-1" />
        <span className="flex-none text-caption text-(--text-3) tabular-nums">
          {translate('{0} agents', { 0: tasks.length })}
        </span>
        <ChevronRight
          size={13}
          aria-hidden="true"
          className="caret -ml-2 flex-none text-(--text-3) [transition:transform_0.15s_var(--ease)] [[data-open]>_[data-slot='collapsible-trigger']_&]:[transform:rotate(90deg)]"
        />
      </CollapsibleTrigger>
      <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={tasks}>
        {/* The rule runs down from the centre of the line's first glyph. */}
        <div className="ml-3.5 flex flex-col [border-left:1px_solid_var(--line)] pl-1">
          {tasks.map((task) => (
            <AgentTaskRow
              key={task.agentId}
              task={task}
              live={live}
              onOpen={() => onOpen(task.agentId)}
              onOpenNewTab={onOpenNewTab ? () => onOpenNewTab(task.agentId) : undefined}
              onStop={onStop}
              readOnly={readOnly}
              showModel={!shared}
            />
          ))}
        </div>
      </FoldPanel>
    </Collapsible>
  )
}
