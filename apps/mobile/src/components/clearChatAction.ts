import { isConversation } from '@ramu/shared/chat/conversations'
import { translate } from '@ramu/shared/i18n'
import { MessageCircleDashed } from '../icons'
import { clearAfterUndo } from '../runtime/clearChat'
import type { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'

/**
 * Clear chat in a conversation's action sheet: its conversation so far goes, after a few seconds' Undo, and it starts
 * fresh in the same thread. `ready` says (and tells the person when not) whether its host can take the change now.
 */
export function clearChatItems(
  chat: Chat,
  store: () => Pick<ReturnType<typeof useStore>, 'invoke' | 'refresh' | 'language'>,
  ready: () => boolean,
  close: () => void,
) {
  if (!isConversation(chat)) return []
  const say = (text: string) => translate(store().language, text)
  return [
    {
      icon: MessageCircleDashed,
      label: say('Clear chat'),
      onPress: () => {
        if (!ready()) return
        close()
        clearAfterUndo(
          async () => {
            await store().invoke(chat.computerId, 'chats.clear', chat.taskId)
            await store().refresh(chat.computerId)
          },
          { cleared: say('Chat cleared'), undo: say('Undo'), failed: say('Could not clear the chat') },
        )
      },
    },
  ]
}
