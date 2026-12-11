import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from '@/icons'
import { earlierWorkRow, type EarlierWork as Marker } from '@ramu/shared/chat/earlierWork'
import type { AgentEvent } from '@ramu/shared/types'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Skeleton } from '@/components/ui/skeleton'
import { FoldPanel } from '../../../chat/FoldPanel'
import { ActivityText } from '../../../chat/ActivityText'
import { MarkdownText } from '../../../chat/MarkdownText'
import { Button } from '@/components/desktop-button'
import { useHost } from '../../../workspace/HostProvider'
import { t, useLanguage } from '../../../i18n'
import { useSkeletonDelay } from '../../../lib/useLoadState'
import { matchedApprovalsOf, toBlocks } from '../lib/blocks'
import { toolResultsOf } from '../lib/derive'
import { useRememberedOpen } from '../lib/openRows'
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
 * difference is that its steps are read from the host when it is opened: a read that takes a while shows a skeleton of
 * its rows, and one that fails says so with a way to try again.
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
  const { from, to, steps } = event
  const { invoke } = useHost()
  const [open, setOpen] = useRememberedOpen(`work:${from}`)
  const [work, setWork] = useState<Work>(null)
  const reading = useRef(false)
  const read = async () => {
    if (reading.current) return
    reading.current = true
    setWork('loading')
    try {
      setWork((await invoke('agent.work', sessionId, from, to)).map((row) => row.event))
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
  const skeleton = useSkeletonDelay(open && work === 'loading')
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
    <WorkSkeleton shown={skeleton} rows={row.thought ? 2 : Math.min(Math.max(steps, 1), 4)} />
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

/** Rows the shape of the steps being read, shown only once the read has taken `SKELETON_DELAY_MS`. */
function WorkSkeleton({ shown, rows }: { shown: boolean; rows: number }) {
  if (!shown) return <span role="status" className="sr-only" aria-label={t('Loading…')} />
  return (
    <div role="status" aria-label={t('Loading…')} className="flex flex-col py-0.5">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} aria-hidden="true" className="flex h-[26px] items-center gap-2">
          <Skeleton className="size-3.5 flex-none rounded-(--radius-s) bg-fill" />
          <Skeleton className="h-3 rounded-(--radius-s) bg-fill" style={{ width: `${[46, 34, 58, 40][index % 4]}%` }} />
        </div>
      ))}
    </div>
  )
}
