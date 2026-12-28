import { useState } from 'react'
import { helperRoster } from '@ramu/shared/chat/helperPresentation'
import { SUMMARY_SHOWN } from '@ramu/shared/chat/threadSummary'
import type { AgentTask } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Bot } from '@/icons'
import { ViewAllRow } from '../../../workspace/summaryParts'
import { formatCount, t as translate, useLanguage } from '../../../i18n'
import { AgentTaskRow } from './AgentTaskRow'

/**
 * The agents of a thread as rows, working first, then done, then earlier ones behind a button. The agents panel draws it
 * with headings; the thread summary draws the first few at work, and one quiet row that opens the panel for the rest.
 */
export function AgentRoster({
  tasks,
  live,
  onOpen,
  onOpenNewTab,
  onStop,
  readOnly = false,
  onAll,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (task: AgentTask) => void
  onOpenNewTab?: (task: AgentTask) => void
  onStop: (task: AgentTask) => void
  readOnly?: boolean
  /** Opens the list of them all. Given by the summary, which shows a few of the working ones and leaves it the rest. */
  onAll?: () => void
}) {
  useLanguage()
  const roster = helperRoster(tasks)
  const [showEarlier, setShowEarlier] = useState(false)
  const row = (entry: AgentTask) => (
    <AgentTaskRow
      key={entry.agentId}
      task={entry}
      live={live}
      wrap
      onOpen={() => onOpen(entry)}
      onOpenNewTab={onOpenNewTab ? () => onOpenNewTab(entry) : undefined}
      onStop={onStop}
      readOnly={readOnly}
    />
  )
  if (onAll) {
    const shown = roster.running.slice(0, SUMMARY_SHOWN)
    const total = roster.running.length + roster.recent.length + roster.earlier.length
    const rest = total - shown.length
    // With every working one here, the row says what the others are; with more at work, only how many there are in all.
    const allDone = shown.length === roster.running.length
    return (
      <>
        {shown.map(row)}
        {rest > 0 && (
          <ViewAllRow
            icon={<Bot aria-hidden="true" />}
            {...(allDone
              ? { label: rest === 1 ? translate('1 agent done') : translate('{0} agents done', { 0: rest }) }
              : { total: formatCount(total) })}
            onClick={onAll}
          />
        )}
      </>
    )
  }
  return (
    <>
      {(
        [
          ['Running', roster.running],
          ['Done', roster.recent],
        ] as const
      ).map(
        ([heading, group]) =>
          group.length > 0 && (
            <section key={heading} aria-label={translate(heading)} className="flex flex-col gap-px pb-2">
              <h3 className="m-0 px-1.5 pb-1 text-caption font-medium text-muted-foreground">
                {translate(heading)} · {group.length}
              </h3>
              {group.map(row)}
            </section>
          ),
      )}
      {roster.earlier.length > 0 && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="justify-start px-1.5"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((value) => !value)}
          >
            {translate('Earlier agents ({0})', { 0: roster.earlier.length })}
          </Button>
          {showEarlier && roster.earlier.map(row)}
        </>
      )}
    </>
  )
}
