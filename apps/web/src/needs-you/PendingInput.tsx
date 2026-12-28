import { useMemo, useState, type ReactNode } from 'react'
import type { ApprovalKeys } from '@/components/approval-card'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { t, useLanguage } from '../i18n'
import { useAgentStream } from '../views/agent/hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from '../views/agent/lib/derive'
import { QuestionDock } from '../chat/QuestionCard'
import { PermissionRequestCard } from '../views/agent/components/PermissionRequestCard'
import { ElicitationCard } from '../chat/ElicitationCard'

/** A thread's open approvals, questions and forms, answered in place from Needs you. */
export function PendingInput({ sessionId, taskId }: { sessionId: string; taskId?: string }) {
  useLanguage()
  const { events, hydrating, catchingUp, loadError, error, setError, retry } = useAgentStream(sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
  const failed = loadError ?? error
  const waiting = events.some(
    (event) =>
      (event.kind === 'question' || event.kind === 'permission-request' || event.kind === 'elicitation') &&
      !outcomes.has(event.requestId),
  )
  const [open, setOpen] = useState(true)
  const questions = events.filter(
    (event): event is Extract<typeof event, { kind: 'question' }> =>
      event.kind === 'question' && !outcomes.has(event.requestId),
  )
  return (
    <div className="flex flex-col gap-2">
      {failed ? (
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="alert">
          <span title={failed}>{t('Couldn’t load the question.')}</span>
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              setError(null)
              retry()
            }}
          >
            {t('Retry')}
          </Button>
        </div>
      ) : waiting ? null : hydrating || catchingUp ? (
        <LoadingLine />
      ) : (
        <span className="text-caption text-muted-foreground">{t('No longer waiting')}</span>
      )}
      {events
        .filter(
          (event): event is Extract<typeof event, { kind: 'permission-request' }> =>
            event.kind === 'permission-request' && !outcomes.has(event.requestId),
        )
        .map((event) => (
          <PermissionRequestCard
            key={event.requestId}
            event={event}
            sessionId={sessionId}
            pending
            outcome={undefined}
          />
        ))}
      <QuestionDock
        sessionId={sessionId}
        taskId={taskId}
        requests={questions}
        states={states}
        open={open}
        onOpenChange={setOpen}
        focus={null}
      />
      {events
        .filter(
          (event): event is Extract<typeof event, { kind: 'elicitation' }> =>
            event.kind === 'elicitation' && !outcomes.has(event.requestId),
        )
        .map((event) => (
          <ElicitationCard
            key={event.requestId}
            sessionId={sessionId}
            request={event}
            pending
            status={states.get(event.requestId) ?? { answers: {}, drafts: {}, waiting: true }}
          />
        ))}
    </div>
  )
}

/**
 * One approval in Needs you's detail pane, as the thread's own card: the full command or input, the host and folder it
 * runs in, and why. Until the thread's events load, `fallback` stands in.
 */
export function PaneApproval({
  sessionId,
  requestId,
  place,
  keys,
  disabled,
  fallback,
}: {
  sessionId: string
  requestId: string
  place: string
  keys: ApprovalKeys
  disabled: boolean
  fallback: ReactNode
}) {
  const { events } = useAgentStream(sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const event = events.find(
    (entry): entry is Extract<typeof entry, { kind: 'permission-request' }> =>
      entry.kind === 'permission-request' && entry.requestId === requestId,
  )
  if (!event || outcomes.has(requestId)) return fallback
  return (
    <PermissionRequestCard
      event={event}
      sessionId={sessionId}
      pending
      outcome={undefined}
      elsewhere
      place={place}
      keys={keys}
      disabled={disabled}
    />
  )
}
