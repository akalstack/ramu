import { ListEnd, Send, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { QueuedMessage } from '@ramu/shared/types'
import { queuedText } from '@ramu/shared/chat/queueActions'
import { t as translate } from '../../../i18n'
import { visibleText } from '../lib/messages'
import { ICON_BUTTON_CLASS } from '../styles'
import { MessageActions } from './MessageActions'
import { SentMessage } from './PendingSubmission'

/**
 * A steer the agent has not taken yet, the last thing in the conversation: it receives it after its current step. Drawn
 * as the sent message it becomes, with what it is waiting for beside it where the time will be.
 */
export function PendingSteer({
  message,
  rise,
  onSendNow,
  onQueue,
  onCancel,
}: {
  message: QueuedMessage
  /** It was sent from this window, so it rises from the message box. */
  rise: boolean
  /** Sends it without waiting for the current step. Left out, as the others, while the host does not have it yet and
   * for viewers. */
  onSendNow?: () => void
  onQueue?: () => void
  onCancel?: () => void
}) {
  const text = message.from ? queuedText(message, translate) : visibleText(message.text)
  return (
    <SentMessage
      text={text}
      attachments={message.attachments ?? []}
      start={rise}
      aside={
        <MessageActions latest className="gap-1 text-caption">
          <span className="min-w-0 truncate text-muted-foreground">
            {message.sending
              ? translate('Sending…')
              : message.held
                ? translate('Held while editing')
                : translate('Sends after the current step')}
          </span>
          {!message.sending && !message.held && onSendNow && (
            <Button
              variant="ghost"
              size="sm"
              title={translate('Send it now, without waiting for the running tool')}
              onClick={onSendNow}
            >
              <Send size={13} />
              {translate('Send now')}
            </Button>
          )}
          {!message.sending && onQueue && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={translate('Move to the queue')}
              title={translate('Move to the queue')}
              onClick={onQueue}
            >
              <ListEnd size={13} />
            </Button>
          )}
          {!message.sending && onCancel && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={translate('Cancel message')}
              title={translate('Cancel message')}
              onClick={onCancel}
            >
              <X size={13} />
            </Button>
          )}
        </MessageActions>
      }
    />
  )
}
