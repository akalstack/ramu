import { ActionSheetIOS, Alert, Platform, View } from 'react-native'
import { Ellipsis, Pencil } from '../icons'
import type { QueuedMessage } from '@ramu/shared/types'
import { SEND_ALL_NOW } from '@ramu/shared/chat/queueActions'
import { font, space } from '../theme'
import { useSay } from '../i18n'
import { visibleText } from '../runtime/transcript'
import { Button, IconButton, T, tap } from './ui'
import { MessageFooter } from './Transcript'

/**
 * The line under a steer the agent has not taken yet, at the end of the conversation. Its bubble is the sent message's
 * own row (see the chat screen), so once delivered only this line changes, to the time and Copy, at the same height.
 * Send now and Edit are on the line; the rest is under More actions, since a narrow phone has no room for all of them
 * beside words in Indonesian or large text.
 */
export function PendingSteerFooter({
  message,
  editing = false,
  onSendNow,
  onSendAll,
  onEdit,
  onRelease,
  onQueue,
  onCancel,
}: {
  message: QueuedMessage
  /** It is open in the message box here, which has Save and Cancel, so its own actions wait. */
  editing?: boolean
  /** Sends it without waiting for the current step. Left out, as the others, while the host does not have it and for
   * viewers. */
  onSendNow?: () => void
  /** Sends every message waiting here now, since they are steered already; given to one of them only. */
  onSendAll?: () => void
  onEdit?: () => void
  /** Lets go of a hold left by an edit elsewhere, or by an app closed during one. */
  onRelease?: () => void
  onQueue?: () => void
  onCancel?: () => void
}) {
  const say = useSay()
  const held = !!message.held || editing
  const settled = !message.sending && !editing
  const first =
    message.held && onRelease
      ? { label: say('Release message'), run: onRelease }
      : onQueue
        ? { label: say('Move to the queue'), run: onQueue }
        : null
  const more = () => {
    if (!first || !onCancel) return
    tap()
    const title = say('Waiting message')
    const choices = [...(onSendAll ? [{ label: say(SEND_ALL_NOW.label), run: onSendAll }] : []), first]
    if (Platform.OS === 'ios')
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title,
          options: [...choices.map((choice) => choice.label), say('Cancel message'), say('Keep')],
          destructiveButtonIndex: choices.length,
          cancelButtonIndex: choices.length + 1,
        },
        (index) => [...choices.map((choice) => choice.run), onCancel][index]?.(),
      )
    else
      Alert.alert(title, undefined, [
        { text: say('Keep'), style: 'cancel' },
        ...choices.map((choice) => ({ text: choice.label, onPress: choice.run })),
        { text: say('Cancel message'), style: 'destructive', onPress: onCancel },
      ])
  }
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
            tone={editing ? 'accent' : 'text2'}
            numberOfLines={1}
            style={{ flexShrink: 1 }}
            {...(message.sending
              ? {}
              : editing
                ? { accessibilityLabel: `${say('Open in the message box')} · ${say('Held while editing')}` }
                : held
                  ? {}
                  : { accessibilityLabel: say('Sends after the current step') })}
          >
            {message.sending ? say('Sending…') : held ? say('Held while editing') : say('After this step')}
          </T>
          {settled && !held && onSendNow ? (
            <Button
              kind="ghost"
              size="sm"
              title={say('Send now')}
              style={{ minHeight: 28, paddingVertical: 0, paddingHorizontal: space.s }}
              accessibilityHint={say('Send it now, without waiting for the running tool')}
              onPress={onSendNow}
            />
          ) : null}
          {/* Another sender's message is worded for the agent, so it is not opened in the message box. */}
          {settled && !message.from && onEdit ? (
            <IconButton icon={Pencil} label={say('Edit message')} size={28} tone="text2" onPress={onEdit} />
          ) : null}
          {settled && first && onCancel ? (
            <IconButton icon={Ellipsis} label={say('More actions')} size={28} tone="text2" onPress={more} />
          ) : null}
        </View>
      }
    />
  )
}
