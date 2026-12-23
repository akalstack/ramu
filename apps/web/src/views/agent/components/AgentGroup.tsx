import { useState } from 'react'
import {
  helperActive,
  helperGlyph,
  helperGroupStartsOpen,
  helperModelLabel,
} from '@ramu/shared/chat/helperPresentation'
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
import { ActivityText } from '../../../chat/ActivityText'
import { cn } from 'cn'

/**
 * Groups the person opened or closed, by thread and group, so the choice outlasts the row scrolling out of the
 * virtualized transcript. It lasts while the app runs.
 */
const chosenOpen = new Map<string, boolean>()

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
  /** Names this group within the app's run, to remember whether the person opened it. */
  memoryKey: string
}) {
  useLanguage()
  const { offline } = useHostConnection()
  const [state, setState] = useState<{ key: string; open: boolean }>(() => ({
    key: memoryKey,
    open: chosenOpen.get(memoryKey) ?? helperGroupStartsOpen(tasks),
  }))
  const open = state.key === memoryKey ? state.open : (chosenOpen.get(memoryKey) ?? helperGroupStartsOpen(tasks))
  if (!tasks.length) return null
  // Without the host a working agent is only last known: it still counts as working, under a still glyph.
  const glyphs = tasks.map((task) => helperGlyph(task, effectiveStatus(task, live), false))
  const counts = COUNTS.flatMap((count) => {
    const n = glyphs.filter((glyph) => glyph === count.glyph).length
    return n ? [{ ...count, n }] : []
  })
  const working = !offline && tasks.some((task) => helperActive(task) && !task.waitingFor)
  // A model every agent shares is said once here rather than on each row, where it ran into the row's activity.
  const sharedModel =
    new Set(tasks.map((task) => `${task.model ?? ''}\n${task.effort ?? ''}`)).size === 1
      ? helperModelLabel({ ...tasks[0]!, name: '' }, translate)
      : ''
  return (
    <Collapsible
      className="agent-group text-control"
      open={open}
      onOpenChange={(next) => {
        chosenOpen.set(memoryKey, next)
        setState({ key: memoryKey, open: next })
      }}
    >
      <CollapsibleTrigger
        render={
          <Button
            variant="ghost"
            className="h-7 min-h-7 w-full justify-start gap-3 rounded-(--radius-row) px-2 py-0 text-control font-normal text-muted-foreground hover:bg-hover hover:text-muted-foreground aria-expanded:bg-transparent aria-expanded:hover:bg-hover"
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
        {sharedModel && (
          <span className="min-w-0 truncate text-caption text-(--text-3)" title={sharedModel}>
            {sharedModel}
          </span>
        )}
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
              showModel={!sharedModel}
            />
          ))}
        </div>
      </FoldPanel>
    </Collapsible>
  )
}
