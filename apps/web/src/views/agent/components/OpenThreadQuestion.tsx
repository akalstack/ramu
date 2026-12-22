import { useMemo, useState } from 'react'
import type { QuestionRequest } from '@ramu/shared/chat/questions'
import { threadQuestionEnd, type ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { QuestionDock } from '../../../chat/QuestionCard'
import { QuestionMarkdown } from '../../../chat/QuestionMarkdown'
import { t } from '../../../i18n'
import { useAgentStream } from '../hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from '../lib/derive'

/** The asking thread's own question form, read live from that thread so drafts and answers match it. */
export function OpenThreadQuestion({ event }: { event: ThreadQuestionEvent }) {
  const { events } = useAgentStream(event.sessionId)
  const outcomes = useMemo(() => outcomesOf(events), [events])
  const states = useMemo(() => questionStatesOf(events), [events])
  const [open, setOpen] = useState(true)
  const request = events.find(
    (entry): entry is QuestionRequest => entry.kind === 'question' && entry.requestId === event.request.requestId,
  )
  if (!request)
    return (
      <QuestionMarkdown taskId={event.taskId}>
        {event.request.questions.map((question) => question.question).join('\n\n')}
      </QuestionMarkdown>
    )
  if (outcomes.has(request.requestId))
    return (
      <span className="text-caption text-muted-foreground">
        {t(threadQuestionEnd(outcomes.get(request.requestId)))}
      </span>
    )
  return (
    <QuestionDock
      sessionId={event.sessionId}
      taskId={event.taskId}
      requests={[request]}
      states={states}
      open={open}
      onOpenChange={setOpen}
      focus={null}
    />
  )
}
