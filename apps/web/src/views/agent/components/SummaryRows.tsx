import { useMemo } from 'react'
import type { AgentEvent } from '@ramu/shared/types'
import { planProgress } from '@ramu/shared/chat/planSteps'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { FileText, ListChecks } from '@/icons'
import { t, useLanguage } from '../../../i18n'
import { usePageIndex } from '../../../pages/pageIndex'
import { useWorkspace } from '../../../workspace/workspace'
import { closeSummaryPopover } from '../../../workspace/summaryPane'
import { Row, RowArrow, ShortList, SUMMARY_POPOVER } from '../../../workspace/summaryParts'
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

/** The artifacts this thread made, latest first; each opens beside the chat. */
export function ThreadResults({ sessionId, taskId }: { sessionId: string; taskId: string }) {
  useLanguage()
  const ws = useWorkspace()
  const { pages } = usePageIndex()
  const made = useMemo(
    () => [...pages.values()].filter((page) => page.sessionId === sessionId).sort((a, b) => b.changedAt - a.changedAt),
    [pages, sessionId],
  )
  return (
    <ShortList
      icon={<FileText aria-hidden="true" />}
      counts={String(made.length)}
      rows={made.map((page) => (
        <Row
          key={page.id}
          icon={
            <span
              className="grid size-4 flex-none place-items-center text-[length:14px] leading-none"
              aria-hidden="true"
            >
              {page.icon}
            </span>
          }
          title={page.title}
          onClick={() => {
            closeSummaryPopover()
            ws.openView(taskId, { kind: 'artifact', artifactId: page.id, title: page.title })
          }}
        >
          <span className="min-w-0 truncate">{page.title}</span>
        </Row>
      ))}
    />
  )
}
