import { ListEnd, Pencil, Play, Send, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { QueuedMessage } from '@ramu/shared/types'
import { queuedAsSent, queuedShows, SEND_ALL_NOW, type SendAllKind } from '@ramu/shared/chat/queueActions'
import { t as translate } from '../../../i18n'
import { ICON_BUTTON_CLASS } from '../styles'
import { MessageActions } from './MessageActions'
import { SendAllButton } from './SendAllButton'
import { UserEntry } from './UserEntry'

/**
 * A steer the agent has not taken yet, the last thing in the conversation: it receives it after its current step. Drawn
 * as the message it becomes, whoever sent it, with what it is waiting for under it where the time will be.
 */
export function PendingSteer({
  message,
  rise,
  editing = false,
  follows,
  onSendNow,
  onSendAll,
  onEdit,
  onRelease,
  onQueue,
  onCancel,
  note,
}: {
  message: QueuedMessage
  /** It was sent from this window, so it rises from the message box. */
  rise: boolean
  /** It is open in the message box here, which has Save and Cancel, so its own actions wait. */
  editing?: boolean
  /** The message right above is from the same sender, whose header names both. */
  follows?: boolean
  /** Sends it without waiting for the current step. Left out, as the others, while the host does not have it yet and
   * for viewers. */
  onSendNow?: () => void
  /** Sends every message waiting here now, since they are steered already; given to one of them only. */
  onSendAll?: (kind: SendAllKind) => void
  onEdit?: () => void
  /** Lets go of a hold left by an edit elsewhere, or by an app closed during one. */
  onRelease?: () => void
  onQueue?: () => void
  onCancel?: () => void
  /** What it waits for while its files are on their way to the host, in place of the agent's step. */
  note?: string
}) {
  if (!queuedShows(message)) return null
  const settled = !message.sending && !editing
  return (
    <UserEntry
      event={queuedAsSent(message)}
      latest
      start={rise}
      busy
      follows={follows}
      actions={
        <MessageActions latest className="gap-1 text-caption">
          <span className="min-w-0 truncate text-muted-foreground">
            {editing && <span className="text-primary">{translate('Open in the message box')} · </span>}
            {note && !editing
              ? note
              : message.sending
                ? translate('Sending…')
                : message.held || editing
                  ? translate('Held while editing')
                  : translate('Sends after the current step')}
          </span>
          {settled && !message.held && onSendNow && (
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
          {settled && onSendAll && <SendAllButton choice={SEND_ALL_NOW} onSend={onSendAll} />}
          {settled && message.held && onRelease && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={translate('Release message')}
              title={translate('Release message')}
              onClick={onRelease}
            >
              <Play size={13} />
            </Button>
          )}
          {/* Another sender's message is worded for the agent, so it is not opened in the message box. */}
          {settled && !message.from && onEdit && (
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={translate('Edit message')}
              title={translate('Edit message')}
              onClick={onEdit}
            >
              <Pencil size={13} />
            </Button>
          )}
          {settled && onQueue && (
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
          {settled && onCancel && (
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
