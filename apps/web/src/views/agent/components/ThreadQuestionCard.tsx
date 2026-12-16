import { useMemo, useState } from 'react'
import { questionPreview, type QuestionRequest } from '@ramu/shared/chat/questions'
import { threadQuestionEnd, type ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { ShieldQuestion } from '@/icons'
import { leadProvider } from '@ramu/shared/chat/threadCard'
import { providerName } from '@ramu/shared/providers/providers'
import { ProviderIcon } from '../../../models/ProviderIcon'
import { useWorkspace } from '../../../workspace/workspace'
import { QuestionDock } from '../../../chat/QuestionCard'
import { QuestionMarkdown } from '../../../chat/QuestionMarkdown'
import { CardBody, CardHeader, TranscriptCard } from '../../../chat/TranscriptCard'
import { t, useLanguage } from '../../../i18n'
import { useAgentStream } from '../hooks/useAgentStream'
import { outcomesOf, questionStatesOf } from '../lib/derive'
import { ThreadLink } from './StartedThreads'

/**
 * A question a thread this one started asks the person, shown where that thread was started as well. It is the same
 * question card as in the thread: answering it here answers the thread, and the card links to the thread. Once the
 * question no longer waits, the card is one line saying how it ended.
 */
export function ThreadQuestionCard({ event }: { event: ThreadQuestionEvent }) {
  useLanguage()
  const first = questionPreview(event.request.dependsOn || event.request.questions[0]?.question || '')
  const provider = leadProvider(useWorkspace().task(event.taskId))
  return (
    <TranscriptCard
      label={t('{0} asks', { 0: event.title })}
      wash={event.open ? 'need' : null}
      data-thread-question={event.open ? 'open' : 'closed'}
    >
      <CardHeader
        icon={<ShieldQuestion />}
        muted={!event.open}
        title={<ThreadLink taskId={event.taskId} title={event.title} />}
        meta={
          event.open
            ? provider && (
                <>
                  <ProviderIcon provider={provider} size={12} className="mr-1 inline-block align-[-2px]" />
                  {providerName(provider)}
                </>
              )
            : first
        }
        trailing={
          <span className={`flex-none text-caption ${event.open ? 'font-medium text-need' : 'text-muted-foreground'}`}>
            {event.open ? t('Needs you') : t(threadQuestionEnd(event.outcome))}
          </span>
        }
      />
      {event.open && (
        <CardBody>
          <OpenQuestion event={event} />
        </CardBody>
      )}
    </TranscriptCard>
  )
}

/** The asking thread's own question form, read live from that thread so drafts and answers match it. */
function OpenQuestion({ event }: { event: ThreadQuestionEvent }) {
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
