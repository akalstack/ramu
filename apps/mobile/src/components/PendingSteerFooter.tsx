import { View } from 'react-native'
import { ListPlus, X } from '../icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { visibleText } from '../runtime/transcript'
import { Button, IconButton, T } from './ui'
import { MessageFooter } from './Transcript'

/**
 * The line under a steer the agent has not taken yet, at the end of the conversation. Its bubble is the sent message's
 * own row (see the chat screen), so once delivered only this line changes, to the time and Copy, at the same height.
 */
export function PendingSteerFooter({
  message,
  onSendNow,
  onQueue,
  onCancel,
}: {
  message: QueuedMessage
  /** Sends it without waiting for the current step. Left out, as the others, while the host does not have it and for
   * viewers. */
  onSendNow?: () => void
  onQueue?: () => void
  onCancel?: () => void
}) {
  const say = useSay()
  return (
    <MessageFooter
      end
      text={visibleText(message.text)}
      copyLabel={say('Copy message')}
      status={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingRight: 2, flexShrink: 1 }}>
          {/* One line at the footer's height, so delivery does not move what is under it. The visible words are short
           * enough to sit beside Send now on a narrow phone; a screen reader hears the whole sentence. */}
          <T
            size={font.caption}
            tone="text2"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
            {...(message.sending || message.held ? {} : { accessibilityLabel: say('Sends after the current step') })}
          >
            {message.sending ? say('Sending…') : message.held ? say('Held while editing') : say('After this step')}
          </T>
          {!message.sending && !message.held && onSendNow ? (
            <Button
              kind="ghost"
              size="sm"
              title={say('Send now')}
              style={{ minHeight: 28, paddingVertical: 0, paddingHorizontal: space.s }}
              accessibilityHint={say('Send it now, without waiting for the running tool')}
              onPress={onSendNow}
            />
          ) : null}
          {!message.sending && onQueue ? (
            <IconButton icon={ListPlus} label={say('Move to the queue')} size={28} tone="text2" onPress={onQueue} />
          ) : null}
          {!message.sending && onCancel ? (
            <IconButton icon={X} label={say('Cancel message')} size={28} tone="text2" onPress={onCancel} />
          ) : null}
        </View>
      }
    />
  )
}
