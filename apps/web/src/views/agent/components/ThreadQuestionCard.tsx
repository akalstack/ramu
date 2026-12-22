import { questionPreview } from '@ramu/shared/chat/questions'
import { threadQuestionEnd, type ThreadQuestionEvent } from '@ramu/shared/chat/threadQuestions'
import { ShieldQuestion } from '@/icons'
import { Button } from '@/components/desktop-button'
import { useWorkspace } from '../../../workspace/workspace'
import { TranscriptRow } from '../../../chat/TranscriptRow'
import { t, useLanguage } from '../../../i18n'
import { ThreadRow } from './StartedThreads'

/**
 * A question a thread this one started asks the person, drawn where it arrived when that thread's own row is no longer
 * in this part of the conversation: the same thread row, answered in place. Once the question no longer waits, it is
 * one quiet line saying how it ended.
 */
export function ThreadQuestionCard({ event, here }: { event: ThreadQuestionEvent; here?: string }) {
  useLanguage()
  const ws = useWorkspace()
  if (event.open) return <ThreadRow question={event} here={here} />
  return (
    <TranscriptRow
      label={t('{0} asks', { 0: event.title })}
      icon={<ShieldQuestion />}
      state={{ text: t(threadQuestionEnd(event.outcome)), tone: 'muted' }}
      title={event.title}
      note={questionPreview(event.request.dependsOn || event.request.questions[0]?.question || '')}
      actions={
        ws.task(event.taskId) && (
          <Button variant="ghost" size="xs" title={t('Open thread')} onClick={() => ws.openTask(event.taskId)}>
            {t('Open')}
          </Button>
        )
      }
      data-thread-question="closed"
    />
  )
}
