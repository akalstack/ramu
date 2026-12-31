import { questionPreview } from '@ramu/shared/chat/questions'
import { threadQuestionEnd, type ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { ShieldQuestion } from '@/icons'
import { useWorkspace } from '../../../workspace/workspace'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { threadKey } from '@ramu/shared/chat/reportPlaces'
import { ThreadRow, type ThreadNews } from './StartedThreads'

/**
 * A question a thread this one started asks the person, drawn where it arrived when that thread's own row is no longer
 * in this part of the conversation: the same thread row, answered in place. Once the question no longer waits, it is
 * a quiet card saying how it ended.
 */
export function ThreadQuestionCard({
  event,
  here,
  news,
  later,
  older,
}: {
  event: ThreadQuestionEvent
  here?: string
  /** What has come from the thread since, which changes this card. */
  news?: ThreadNews
  later?: ReadonlySet<string>
  older?: ReadonlySet<string>
}) {
  useLanguage()
  const ws = useWorkspace()
  if (event.open) {
    const key = threadKey(event)
    return (
      <ThreadRow
        question={event}
        news={news?.get(key)}
        here={here}
        later={!!later?.has(key)}
        older={!!older?.has(key)}
      />
    )
  }
  return (
    <TranscriptRow
      label={t('{0} asks', { 0: event.title })}
      icon={<ShieldQuestion />}
      state={{ text: t(threadQuestionEnd(event.outcome)), tone: 'muted' }}
      title={event.title}
      note={questionPreview(event.request.dependsOn || event.request.questions[0]?.question || '')}
      card
      meta={[t('Question')]}
      onPress={ws.task(event.taskId) ? () => ws.openTask(event.taskId) : undefined}
      data-thread-question="closed"
    />
  )
}
