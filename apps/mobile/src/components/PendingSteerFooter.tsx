import { View } from 'react-native'
import { ListPlus, X } from '../icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { font } from '../theme'
import { useSay } from '../i18n'
import { visibleText } from '../runtime/transcript'
import { IconButton, T } from './ui'
import { MessageFooter } from './Transcript'

/**
 * The line under a steer the agent has not taken yet, at the end of the conversation. Its bubble is the sent message's
 * own row (see the chat screen), so once delivered only this line changes, to the time and Copy, at the same height.
 */
export function PendingSteerFooter({
  message,
  onQueue,
  onCancel,
}: {
  message: QueuedMessage
  /** Left out while the host does not have it, and for viewers. */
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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingRight: 2, maxWidth: '86%' }}>
          <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
            {message.sending
              ? say('Sending…')
              : message.held
                ? say('Held while editing')
                : say('Sends after the current step')}
          </T>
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
