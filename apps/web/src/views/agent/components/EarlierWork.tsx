import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronRight } from '@/icons'
import { earlierWorkRow, workKey, type EarlierWork as Marker, type Row } from '@ramu/shared/chat/earlierWork'
import type { AgentEvent } from '@ramu/shared/types'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { LoadingLine } from '@/components/loading-line'
import { InFoundRow } from '../../../chat/unfold'
import { FoldPanel } from '../../../chat/FoldPanel'
import { ActivityText } from '../../../chat/ActivityText'
import { MarkdownText } from '../../../chat/MarkdownText'
import { Button } from '@/components/desktop-button'
import { useHost } from '../../../workspace/HostProvider'
import { t, useLanguage } from '../../../i18n'
import { FindWork } from '../hooks/useEarlierWork'
import { matchedApprovalsOf, toBlocks } from '../lib/blocks'
import { toolResultsOf } from '../lib/derive'
import { runNames, useFold } from '../lib/openRows'
import type { ToolEntry } from '../lib/toolThinking'
import {
  CARET_CLASS,
  DISCLOSURE_ROW_CLASS,
  TOOL_DISCLOSURE_PANEL_CLASS,
  TOOL_ICON_CLASS,
  TOOL_SUMMARY_CLASS,
} from '../styles'
import { THOUGHT_BODY_CLASS } from './ThinkingRow'
import {
  TOOL_GROUP_CARET_SIZE,
  TOOL_GROUP_CLASS,
  TOOL_GROUP_LABEL_CLASS,
  TOOL_GROUP_TRIGGER_CLASS,
  ToolGroupSteps,
} from './ToolGroup'
import { WorkRowIcon } from './ToolIcon'

type Work = AgentEvent[] | 'loading' | 'failed' | null

/**
 * Work from earlier in a long thread, drawn as the folded group of its calls (or the thought) it stands for. The only
 * difference is that its steps are read from the host when it is opened: a read that takes a while says it is loading,
 * and one that fails says so with a way to try again.
 */
export function EarlierWork({
  event,
  sessionId,
  taskId,
  cwd,
}: {
  event: Marker
  sessionId: string
  taskId?: string
  cwd: string
}) {
  useLanguage()
  const { from, to } = event
  const { invoke } = useHost()
  // Once read, it goes by the names its steps will have when the turn is loaded in full, so it is still open then.
  const [steps, setSteps] = useState<readonly string[]>([])
  const [open, setOpen] = useFold([`work:${from}`, ...steps], [])
  const [work, setWork] = useState<Work>(null)
  const reading = useRef(false)
  const take = (rows: readonly Row[]) => {
    const events = rows.map((row) => row.event)
    const tools = toBlocks(events).flatMap((block) => (block.kind === 'tools' ? block.tools : []))
    const thought = rows.find((row) => row.event.kind === 'thinking')
    setWork(events)
    setSteps(tools.length ? runNames(tools) : thought ? [`thinking:${thought.seq}`] : [])
  }
  const read = async () => {
    if (reading.current) return
    reading.current = true
    setWork('loading')
    try {
      take(await invoke('agent.work', sessionId, from, to))
    } catch {
      setWork('failed')
    } finally {
      reading.current = false
    }
  }
  // Opened, or left open when the row was drawn again: what it holds is read then.
  useEffect(() => {
    if (open && work === null) void read()
  })
  // Find has read these steps already: the row its match is in holds them, closed, for the match to be shown.
  const holdsMatch = useContext(InFoundRow)
  const readByFind = useContext(FindWork).get(workKey(event))
  useLayoutEffect(() => {
    if (holdsMatch && readByFind && !Array.isArray(work)) take(readByFind)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a match is in it; what was read does not change
  }, [holdsMatch, readByFind])
  const row = earlierWorkRow(event, t, cwd)
  const loaded = Array.isArray(work) ? work : null
  const body = loaded ? (
    row.thought ? (
      <MarkdownText density="compact" className={THOUGHT_BODY_CLASS}>
        {thoughtsOf(loaded)}
      </MarkdownText>
    ) : (
      <ToolGroupSteps
        entries={entriesOf(loaded)}
        results={toolResultsOf(loaded)}
        approvals={matchedApprovalsOf(loaded)}
        cwd={cwd}
        taskId={taskId}
        onForgetApproval={(requestId, scope) =>
          invoke('agent.forgetPermission', sessionId, requestId, scope).then(() => undefined)
        }
      />
    )
  ) : work === 'failed' ? (
    <div className="flex items-center gap-1 py-1 text-caption text-muted-foreground" role="status">
      <span>{t('Couldn’t load')}</span>
      <span aria-hidden="true">·</span>
      <Button variant="link" size="xs" onClick={() => void read()}>
        {t('Retry')}
      </Button>
    </div>
  ) : (
    <LoadingLine className="justify-start px-0 py-1" />
  )
  if (row.thought)
    return (
      <Collapsible open={open} onOpenChange={setOpen} className={`thinking ${DISCLOSURE_ROW_CLASS}`}>
        <CollapsibleTrigger render={<Button variant="ghost" className="w-full min-w-0" />}>
          <WorkRowIcon icon={row.icon} className={TOOL_ICON_CLASS} />
          <span className="flex min-w-0">
            <ActivityText active={false} className={TOOL_SUMMARY_CLASS}>
              {open ? t('Thought') : row.title}
            </ActivityText>
          </span>
          <ChevronRight size={12} className={CARET_CLASS} aria-hidden="true" />
        </CollapsibleTrigger>
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={loaded}>
          {body}
        </FoldPanel>
      </Collapsible>
    )
  return (
    <div>
      <Collapsible open={open} onOpenChange={setOpen} className={TOOL_GROUP_CLASS}>
        <CollapsibleTrigger render={<Button variant="ghost" className={TOOL_GROUP_TRIGGER_CLASS} />}>
          <WorkRowIcon icon={row.icon} className={TOOL_ICON_CLASS} />
          <span className="flex min-w-0">
            <ActivityText active={false} className={TOOL_GROUP_LABEL_CLASS}>
              {row.title}
            </ActivityText>
          </span>
          <ChevronRight size={TOOL_GROUP_CARET_SIZE} className={CARET_CLASS} aria-hidden="true" />
        </CollapsibleTrigger>
        {/* Steps not read from the host yet hold nothing Find could reach. */}
        <FoldPanel className={TOOL_DISCLOSURE_PANEL_CLASS} holds={loaded}>
          {body}
        </FoldPanel>
      </Collapsible>
    </div>
  )
}

/** The calls and thoughts an open group lists, in the order they came. */
function entriesOf(work: AgentEvent[]): ToolEntry[] {
  return toBlocks(work).flatMap<ToolEntry>((block) =>
    block.kind === 'tools' ? block.tools : block.event.kind === 'thinking' ? [block.event] : [],
  )
}

/** A run of thought alone reads as one thought, as back-to-back thoughts do in a group. */
function thoughtsOf(work: AgentEvent[]): string {
  return work
    .flatMap((event) => (event.kind === 'thinking' && event.text.trim() ? [event.text.trim()] : []))
    .join('\n\n')
}
