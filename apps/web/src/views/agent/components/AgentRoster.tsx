import { useState } from 'react'
import { helperRoster } from '@ramu/shared/chat/helperPresentation'
import type { AgentTask } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Bot } from '@/icons'
import { FoldRow } from '../../../workspace/summaryParts'
import { t as translate, useLanguage } from '../../../i18n'
import { AgentTaskRow } from './AgentTaskRow'

/**
 * The agents of a thread as rows, working first, then done, then earlier ones behind a button. The agents panel draws it
 * with headings; the thread summary draws it inline (`inline`), where the working ones stand out and the finished ones
 * fold behind one quiet "N agents done" row.
 */
export function AgentRoster({
  tasks,
  live,
  onOpen,
  onOpenNewTab,
  onStop,
  readOnly = false,
  inline = false,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (task: AgentTask) => void
  onOpenNewTab?: (task: AgentTask) => void
  onStop: (task: AgentTask) => void
  readOnly?: boolean
  inline?: boolean
}) {
  useLanguage()
  const roster = helperRoster(tasks)
  const [showEarlier, setShowEarlier] = useState(false)
  const [showDone, setShowDone] = useState(false)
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
  if (inline) {
    // The summary lists them all (the roster's cap is for the panel).
    const done = [...roster.recent, ...roster.earlier]
    return (
      <>
        {roster.running.map(row)}
        {done.length > 0 && (
          <FoldRow icon={<Bot aria-hidden="true" />} open={showDone} onToggle={() => setShowDone((value) => !value)}>
            {done.length === 1 ? translate('1 agent done') : translate('{0} agents done', { 0: done.length })}
          </FoldRow>
        )}
        {showDone && (
          <div data-unfolded="" className="flex flex-col gap-0.5">
            {done.map(row)}
          </div>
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
