import { useMemo, useState, type ReactNode } from 'react'
import type { ApprovalKeys } from '@/components/approval-card'
import { useAgentStream } from '../views/agent/hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from '../views/agent/lib/derive'
import { QuestionDock } from '../chat/QuestionCard'
import { PermissionRequestCard } from '../views/agent/components/PermissionRequestCard'
import { ElicitationCard } from '../chat/ElicitationCard'

/** A thread's open approvals, questions and forms, answered in place from Needs you. */
export function PendingInput({ sessionId, taskId }: { sessionId: string; taskId?: string }) {
  const { events } = useAgentStream(sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
  const [open, setOpen] = useState(true)
  const questions = events.filter(
    (event): event is Extract<typeof event, { kind: 'question' }> =>
      event.kind === 'question' && !outcomes.has(event.requestId),
  )
  return (
    <div className="flex flex-col gap-2">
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

/** A thread's open approvals only, each as the one approval card, answered exactly as in the thread. */
export function PendingApprovals({ sessionId, elsewhere = false }: { sessionId: string; elsewhere?: boolean }) {
  const { events } = useAgentStream(sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const open = events.filter(
    (event): event is Extract<typeof event, { kind: 'permission-request' }> =>
      event.kind === 'permission-request' && !outcomes.has(event.requestId),
  )
  if (!open.length) return null
  return (
    <div className="flex flex-col gap-2">
      {open.map((event) => (
        <PermissionRequestCard
          key={event.requestId}
          event={event}
          sessionId={sessionId}
          pending
          outcome={undefined}
          elsewhere={elsewhere}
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
