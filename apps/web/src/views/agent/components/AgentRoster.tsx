import { useState } from 'react'
import { helperRoster } from '@ramu/shared/chat/helperPresentation'
import type { AgentTask } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t as translate, useLanguage } from '../../../i18n'
import { AgentTaskRow } from './AgentTaskRow'

/** Past this many finished agents, the summary keeps them behind one "N done" line. */
export const SUMMARY_DONE_VISIBLE = 5

/**
 * The agents of a thread as rows, working first, then done, then earlier ones behind a button. The agents panel draws it
 * with headings; the thread summary draws it inline (`inline`), where the working ones need no heading and a long run of
 * finished ones folds behind "N done".
 */
export function AgentRoster({
  tasks,
  live,
  onOpen,
  onStop,
  readOnly = false,
  inline = false,
}: {
  tasks: AgentTask[]
  live: boolean
  onOpen: (task: AgentTask) => void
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
      onStop={onStop}
      readOnly={readOnly}
    />
  )
  if (inline) {
    // The summary lists them all (the roster's cap is for the panel); the oldest still fold away.
    const done = [...roster.recent, ...roster.earlier]
    const folded = done.length > SUMMARY_DONE_VISIBLE && !showDone
    return (
      <>
        {roster.running.map(row)}
        {done.length > 0 && (
          <>
            {done.length > SUMMARY_DONE_VISIBLE && (
              <Button
                variant="ghost"
                size="sm"
                className="h-7 justify-start px-2 text-caption text-muted-foreground"
                aria-expanded={!folded}
                onClick={() => setShowDone((value) => !value)}
              >
                {translate('{0} done', { 0: done.length })}
              </Button>
            )}
            {!folded && done.map(row)}
          </>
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
