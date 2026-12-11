import { Pencil, Send, Trash2 } from '@/icons'
import { Button } from '@/components/desktop-button'
import type { QueuedMessage } from '@ramu/shared/types'
import { useHost } from '../../../workspace/HostProvider'
import { t as translate } from '../../../i18n'
import { visibleText } from '../lib/messages'
import { parseAnswerMessage } from '@ramu/shared/chat/questions'
import { steerWaitLine, type AgentStep } from '@ramu/shared/chat/agentActivity'
import { AnsweredNote } from './AnsweredNote'
import { MessageActions } from './MessageActions'
import { SentMessage } from './PendingSubmission'
import { ICON_BUTTON_CLASS } from '../styles'

type Act = (fn: () => Promise<unknown>) => Promise<void>

/**
 * A steer waiting for the running turn, shown after the latest tool call. It joins the transcript as a sent message once
 * the turn takes it. Editing opens it in the message box and holds it on the host until the edit is saved or cancelled.
 */
export function SteeringMessage({
  sessionId,
  message,
  parts = [message],
  readOnly,
  editing,
  act,
  onEdit,
  onSendNow,
  onRemoved,
  step,
}: {
  sessionId: string
  message: QueuedMessage
  /** The queue's own messages this one stands for, when several from one sender wait as one. */
  parts?: QueuedMessage[]
  readOnly: boolean
  /** Open in the message box, held on the host until it is saved or cancelled. */
  editing: boolean
  act: Act
  onEdit: () => void
  /** Stops the turn, and the tool call it waits on, and sends it as the next one. */
  onSendNow: () => void
  /** The person removed it: it leaves at once instead of waiting for its message to show in the transcript. */
  onRemoved?: () => void
  /** What the running turn is doing, so the line can name the call it waits on. */
  step?: AgentStep | null
}) {
  const { invoke } = useHost()
  // An answer on its way to the agent reads as it will once sent: one line leading to the question's card, not the
  // delivery note the agent reads. It is not the person's to edit, and removing it would leave the card answered
  // with the agent never told.
  const answers = parseAnswerMessage(message.text)
  const text = answers ? '' : visibleText(message.text)
  const remove = () => {
    onRemoved?.()
    void act(() => Promise.all(parts.map((part) => invoke('agent.removeQueued', sessionId, part.id))))
  }
  const several = parts.length > 1
  const line = steerWaitLine(step, parts.length)
  const waiting = !editing && !message.held && !message.sending
  return (
    // The sent message's own layout, its footer line included, so when the turn takes it the message drawn in its place
    // is the same height and nothing under it moves. It carries on the rise the copy shown while sending began.
    <SentMessage
      text={text}
      attachments={message.attachments ?? []}
      start={false}
      note={answers && <AnsweredNote requestId={answers.requestId} body={answers.body} />}
    >
      <MessageActions latest className="mt-0.5 mr-1 gap-1 text-caption">
        <span
          className={`min-w-0 truncate ${editing ? 'text-primary' : ''}`}
          title={waiting && line.detail ? translate('Waiting for {0}', { 0: line.detail }) : undefined}
        >
          {editing
            ? translate('Open in the message box')
            : message.held
              ? translate('Held while editing')
              : message.sending
                ? translate('Sending…')
                : translate(line.text, line.values)}
        </span>
        {!readOnly && !editing && !answers && !message.sending && (
          <>
            {!message.held && (
              <Button
                variant="ghost"
                size="icon-xs"
                className={ICON_BUTTON_CLASS}
                aria-label={translate('Send now')}
                title={translate('Send it now, without waiting for the running tool')}
                onClick={onSendNow}
              >
                <Send size={13} />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={several ? translate('Edit the latest message') : translate('Edit steering message')}
              title={several ? translate('Edit the latest message') : translate('Edit')}
              onClick={onEdit}
            >
              <Pencil size={13} />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON_CLASS}
              aria-label={several ? translate('Remove these messages') : translate('Remove steering message')}
              title={several ? translate('Remove these messages') : translate('Remove')}
              onClick={remove}
            >
              <Trash2 size={13} />
            </Button>
          </>
        )}
      </MessageActions>
    </SentMessage>
  )
}
