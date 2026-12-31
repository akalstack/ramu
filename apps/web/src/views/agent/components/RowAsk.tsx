import { useMemo } from 'react'
import type { QuestionRequest } from '@ramu/shared/chat/questions'
import { threadQuestionEnd } from '@ramu/shared/chat/threadQuestions'
import { Button } from '@/components/desktop-button'
import { LoadingLine } from '@/components/loading-line'
import { QuestionDock } from '../../../chat/QuestionCard'
import type { QuestionFocus } from '../../../chat/questionForms'
import { QuestionMarkdown } from '../../../chat/QuestionMarkdown'
import { t } from '../../../i18n'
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
  focus,
  onOpenThread,
}: {
  request: AskedRequest
  taskId: string
  /** What it asks, for while the form cannot be shown. */
  text: string
  /** The person's press that opened it, so the form takes the keyboard once; none for a card drawn again. */
  focus: QuestionFocus | null
  onOpenThread?: () => void
}) {
  const { events, hydrating, catchingUp, loadError, error, setError, retry } = useAgentStream(request.sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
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
        onOpenChange={() => {}}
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
