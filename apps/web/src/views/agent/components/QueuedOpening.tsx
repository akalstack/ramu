import { Clock } from '@/icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { t as translate } from '../../../i18n'
import { visibleText } from '../lib/messages'
import { MessageActions } from './MessageActions'
import { SentMessage } from './PendingSubmission'

/**
 * A new thread's first message while the host holds it, such as during an undo or other rewrite of its checkout. It
 * reads as the opening message rather than leaving the thread empty. It joins the transcript once sent.
 */
export function QueuedOpening({ message }: { message: QueuedMessage }) {
  const text = visibleText(message.text)
  return (
    <SentMessage
      text={text}
      attachments={message.attachments ?? []}
      start={false}
      aside={
        <MessageActions latest className="gap-1.5 text-caption">
          <Clock size={12} className="flex-none" />
          <span>{translate('Queued')}</span>
        </MessageActions>
      }
    />
  )
}
