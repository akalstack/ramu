import { Clock } from '@/icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { queuedAsSent } from '@ramu/shared/chat/queueActions'
import { t as translate } from '../../../i18n'
import { MessageActions } from './MessageActions'
import { UserEntry } from './UserEntry'

/**
 * A new thread's first message while the host holds it, such as during an undo or other rewrite of its checkout. It
 * reads as the opening message rather than leaving the thread empty. It joins the transcript once sent.
 */
export function QueuedOpening({ message }: { message: QueuedMessage }) {
  return (
    <UserEntry
      event={queuedAsSent(message)}
      latest
      busy
      actions={
        <MessageActions latest className="gap-1.5 text-caption">
          <Clock size={12} className="flex-none" />
          <span>{translate('Queued')}</span>
        </MessageActions>
      }
    />
  )
}
