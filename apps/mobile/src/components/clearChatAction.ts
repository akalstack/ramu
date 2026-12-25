import { translate } from '@ramu/shared/i18n'
import { Alert } from 'react-native'
import { clearAfterUndo } from '../runtime/clearChat'
import type { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'

/**
 * Clear chat… in a conversation's menu: asks first, then its conversation so far goes, after a few seconds' Undo, and
 * it starts fresh in the same thread. `ready` says (and tells the person when not) whether its host can take the
 * change now.
 */
export function confirmClearChat(
  chat: Chat,
  store: () => Pick<ReturnType<typeof useStore>, 'invoke' | 'refresh' | 'language'>,
  ready: () => boolean,
) {
  if (!ready()) return
  const say = (text: string) => translate(store().language, text)
  Alert.alert(
    say('Clear this conversation?'),
    [
      say('Its messages so far are deleted. The project stays where it is and starts fresh.'),
      ...(chat.instructions === 'set' ? [say('Its instructions are kept.')] : []),
    ].join(' '),
    [
      { text: say('Cancel'), style: 'cancel' },
      {
        text: say('Clear conversation'),
        style: 'destructive',
        onPress: () => {
          if (!ready()) return
          clearAfterUndo(
            async () => {
              await store().invoke(chat.computerId, 'chats.clear', chat.taskId)
              await store().refresh(chat.computerId)
            },
            {
              cleared: say('Conversation cleared'),
              undo: say('Undo'),
              failed: say('Could not clear the conversation'),
            },
          )
        },
      },
    ],
  )
}
