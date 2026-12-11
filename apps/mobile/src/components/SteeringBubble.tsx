import { View } from 'react-native'
import { Pencil, Send, Trash2 } from '../icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { answerPairs, parseAnswerMessage } from '@ramu/shared/chat/questions'
import { steerWaitLine, type AgentStep } from '@ramu/shared/chat/agentActivity'
import { font } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { visibleText } from '../runtime/transcript'
import { IconButton, T } from './ui'
import { MessageFooter } from './Transcript'

/** Whether a steer is answers to the agent's questions, which read as the line they become once sent. */
export function isSteeringAnswers(message: QueuedMessage): boolean {
  return parseAnswerMessage(message.text) !== null
}

/**
 * Answers on their way to the agent, read as the line they become once sent, not the delivery note the agent reads.
 * They are not the person's to edit, and removing them would leave the questions answered with the agent never told.
 */
export function SteeringAnswers({ chatId, message }: { chatId: string; message: QueuedMessage }) {
  const say = useSay()
  const answers = parseAnswerMessage(message.text)
  const count = answers ? answerPairs(answers.body).length : 0
  return (
    <View style={{ alignSelf: 'flex-end', maxWidth: '86%', alignItems: 'flex-end', gap: 4 }}>
      <T size={font.control} tone="text2">
        {count === 1 ? say('Answered 1 question') : say('Answered {0} questions', { 0: count })}
      </T>
      <SteeringFooter chatId={chatId} message={message} readOnly editing={false} onEdit={() => {}} />
    </View>
  )
}

/**
 * The line under a steer waiting for the running turn, shown after the latest tool call like the desktop. Its bubble
 * is the sent message's own row (see the chat screen), so when the turn takes it only this line changes, to the sent
 * message's time and Copy, at the same height. Editing opens it in the message box and holds it on the host until the
 * edit is saved or cancelled; a saved edit goes out as a new steer.
 */
export function SteeringFooter({
  chatId,
  message,
  parts = [message],
  readOnly,
  editing,
  onEdit,
  step,
}: {
  chatId: string
  message: QueuedMessage
  /** The queue's own messages this one stands for, when several from one sender wait as one. */
  parts?: QueuedMessage[]
  readOnly: boolean
  /** Open in the message box, held on the host until it is saved or cancelled. */
  editing: boolean
  onEdit: () => void
  /** What the running turn is doing, so the line can name the call it waits on. */
  step?: AgentStep | null
}) {
  const say = useSay()
  const { removeQueued, sendQueuedNow } = useStore()
  const several = parts.length > 1
  const line = steerWaitLine(step, parts.length)
  return (
    <MessageFooter
      end
      text={visibleText(message.text)}
      copyLabel={say('Copy message')}
      status={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingRight: 2, maxWidth: '86%' }}>
          <T
            size={font.caption}
            tone={editing ? 'accent' : 'text2'}
            numberOfLines={1}
            style={{ flexShrink: 1 }}
            accessibilityLabel={`${say('Steer')}: ${visibleText(message.text)}`}
          >
            {editing
              ? say('Open in the message box')
              : message.held
                ? say('Held while editing')
                : message.sending
                  ? say('Sending…')
                  : say(line.text, line.values)}
          </T>
          {readOnly || editing || message.sending ? null : (
            <>
              {message.held ? null : (
                // Stops the turn, and the tool call it waits on, and sends it as the next one.
                <IconButton
                  icon={Send}
                  label={say('Send now')}
                  size={28}
                  tone="text2"
                  onPress={() => sendQueuedNow(chatId, message.id)}
                />
              )}
              <IconButton
                icon={Pencil}
                label={several ? say('Edit the latest message') : say('Edit steering message')}
                size={28}
                tone="text2"
                onPress={onEdit}
              />
              <IconButton
                icon={Trash2}
                label={several ? say('Remove these messages') : say('Remove steering message')}
                size={28}
                tone="text2"
                onPress={() => parts.forEach((part) => removeQueued(chatId, part.id))}
              />
            </>
          )}
        </View>
      }
    />
  )
}
