import { useMemo } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { planProgress } from '@ramu/shared/chat/planSteps'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { AppWindow, ListChecks } from '@/icons'
import { formatCount, t, useLanguage } from '../../../i18n'
import { usePageIndex } from '../../../pages/pageIndex'
import { useWorkspace } from '../../../workspace/workspace'
import { useSummaryActions } from '../../../workspace/summaryPane'
import { Row, RowArrow, SUMMARY_POPOVER } from '../../../workspace/summaryParts'
import { PlanSteps } from './PlanCard'

/** How far the agent is in its own list of steps; it opens the list. Nothing once every step is done. */
export function ThreadProgressRow({ entries }: { entries: Extract<AgentEvent, { kind: 'plan' }>['entries'] }) {
  useLanguage()
  const progress = planProgress(entries)
  if (!progress) return null
  const count = t('{0} of {1}', { 0: progress.done, 1: progress.total })
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Row
            icon={<ListChecks aria-hidden="true" />}
            className="plan-row"
            title={progress.step}
            aria-label={`${t('Plan')} · ${count} · ${progress.step}`}
            value={<RowArrow />}
          >
            <span className="flex-none tabular-nums">{count}</span>
            <span className="min-w-0 truncate text-muted-foreground">{progress.step}</span>
          </Row>
        }
      />
      <PopoverContent {...SUMMARY_POPOVER} aria-label={t('Plan')}>
        <div className="min-h-0 overflow-y-auto px-4 py-3">
          <PlanSteps entries={entries} />
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** What this thread made; it opens beside the chat. */
export function ThreadResults({ sessionId, taskId }: { sessionId: string; taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { closePopover } = useSummaryActions(taskId)
  const { pages } = usePageIndex()
  const made = useMemo(
    () => [...pages.values()].filter((page) => page.sessionId === sessionId).sort((a, b) => b.changedAt - a.changedAt),
    [pages, sessionId],
  )
  const [only] = made
  if (!only) return null
  // One is named and opened; several are counted, and listed in their tab.
  const several = made.length > 1
  return (
    <Row
      icon={
        several ? (
          <AppWindow aria-hidden="true" />
        ) : (
          <span className="grid size-4 flex-none place-items-center text-[length:14px] leading-none" aria-hidden="true">
            {only.icon}
          </span>
        )
      }
      value={several ? formatCount(made.length) : undefined}
      title={several ? undefined : only.title}
      onClick={() => {
        closePopover()
        ws.openView(
          taskId,
          several ? { kind: 'outputs' } : { kind: 'artifact', artifactId: only.id, title: only.title },
        )
      }}
    >
      {/* The heading above says what these are, so the row names them. */}
      <span className="min-w-0 truncate">{made.map((page) => page.title).join(', ')}</span>
    </Row>
  )
}
