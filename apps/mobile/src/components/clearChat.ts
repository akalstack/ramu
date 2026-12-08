import { Alert } from 'react-native'
import type { useSay } from '../i18n'
import type { Store } from '../runtime/store'
import { showError, showToast } from '../runtime/toast'

const reason = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/**
 * Clear for Ramu's main chat or a topic's chat, the same from its long-press menu, its aside menu and `/clear`, as the
 * desktop has it: asked first (a running turn stops), then the host puts the conversation away where session_search
 * still finds it, and the toast's Undo brings it back.
 */
export function confirmClearChat(
  store: Store,
  say: ReturnType<typeof useSay>,
  chat: { computerId: string; taskId: string; topic?: boolean; working?: boolean },
  after?: () => void,
): void {
  const clear = () =>
    void store
      .invoke(chat.computerId, 'ramuChat.clear', chat.taskId)
      .then((result) => {
        after?.()
        if (!result.cleared) return
        showToast(chat.topic ? say('Topic chat cleared') : say('Main chat cleared'), {
          label: 'undo',
          run: () =>
            void store
              .invoke(chat.computerId, 'ramuChat.undoClear', chat.taskId)
              .catch((cause: unknown) => showError(reason(cause))),
        })
      })
      .catch((cause: unknown) => showError(reason(cause)))
  Alert.alert(
    chat.topic ? say('Clear this topic’s chat?') : say('Clear the main chat?'),
    chat.working
      ? `${say('Ramu starts a fresh conversation. Undo brings it back.')} ${say('Ramu is working on a reply; clearing stops it.')}`
      : say('Ramu starts a fresh conversation. Undo brings it back.'),
    [
      { text: say('Cancel'), style: 'cancel' },
      { text: chat.working ? say('Stop and clear') : say('Clear'), style: 'destructive', onPress: clear },
    ],
  )
}
