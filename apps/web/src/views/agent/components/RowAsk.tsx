import { useMemo, useState } from 'react'
import type { QuestionRequest } from '@ramu/shared/chat/questions'
import { threadQuestionEnd } from '@ramu/shared/chat/threadQuestions'
import type { RowActionRequest } from '@ramu/shared/chat/threadRowView'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { ActionPlaceButton } from '../../../chat/ActionPlaceButton'
import { notifyError } from '../../../chat/Notifications'
import { actionAnswerLabel, QuestionDock } from '../../../chat/QuestionCard'
import { QuestionMarkdown } from '../../../chat/QuestionMarkdown'
import { t } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useAgentStream } from '../hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from '../lib/derive'

/** Where a thread's question is, so its row can answer it. */
export interface AskedRequest {
  sessionId: string
  requestId: string
}

/**
 * The asking thread's own question form, read live from that thread so drafts and answers match it. It says at once
 * what it is doing: reading the question, why it could not, or how the question ended. A request only the thread itself
 * can answer, such as a secret, opens there.
 */
export function RowQuestion({
  request,
  taskId,
  text,
  onClose,
  onOpenThread,
}: {
  request: AskedRequest
  taskId: string
  /** What it asks, for while the form cannot be shown. */
  text: string
  /** The form opened in the thread itself, so the card's folds. */
  onClose: () => void
  onOpenThread?: () => void
}) {
  const { events, hydrating, catchingUp, loadError, error, setError, retry } = useAgentStream(request.sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
  // The person asked for this form, so it takes the keyboard as it appears.
  const [focus] = useState(() => ({ requestId: request.requestId, at: Date.now() }))
  const ended = outcomes.get(request.requestId)
  const question = events.find(
    (entry): entry is QuestionRequest => entry.kind === 'question' && entry.requestId === request.requestId,
  )
  if (ended) return <span className="text-caption text-muted-foreground">{t(threadQuestionEnd(ended))}</span>
  if (question)
    return (
      <QuestionDock
        sessionId={request.sessionId}
        taskId={taskId}
        requests={[question]}
        states={states}
        open
        onOpenChange={(open) => !open && onClose()}
        focus={focus}
        inCard
      />
    )
  const failed = loadError ?? error
  return (
    <div className="flex min-w-0 flex-col items-start gap-1.5" data-row-question="">
      {text && <QuestionMarkdown taskId={taskId}>{text}</QuestionMarkdown>}
      {failed ? (
        <div className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground" role="alert">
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
      ) : hydrating || catchingUp ? (
        <LoadingLine />
      ) : (
        onOpenThread && (
          <Button variant="secondary" size="xs" onClick={onOpenThread}>
            {t('Answer in the thread')}
          </Button>
        )
      )}
    </div>
  )
}

/** A thread that asks the person to act somewhere: the button that takes them there, then its own answers. */
export function RowActionButtons({
  request,
  taskId,
  onOpenThread,
}: {
  request: RowActionRequest
  taskId: string
  onOpenThread?: () => void
}) {
  const { invoke } = useHost()
  // The answer sent, until the thread itself says it no longer asks.
  const [sent, setSent] = useState<string | null>(null)
  const answer = (option: string) => {
    setSent(request.requestId)
    void invoke('agent.replyQuestion', request.sessionId, request.requestId, { [request.key]: option }).catch(
      (error: unknown) => {
        setSent(null)
        notifyError(errorText(error))
      },
    )
  }
  return (
    <>
      <ActionPlaceButton size="xs" place={request.place} taskId={taskId} showThread={onOpenThread} />
      {request.answers.map((option) => (
        <Button
          key={option}
          variant="secondary"
          size="xs"
          disabled={sent === request.requestId}
          onClick={() => answer(option)}
          data-row-answer={option}
        >
          {actionAnswerLabel(option)}
        </Button>
      ))}
    </>
  )
}
