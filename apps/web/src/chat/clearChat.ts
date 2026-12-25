import { notify } from '@/components/app-toaster'
import { t } from '../i18n'
import { notifyError } from './Notifications'
import { errorText } from '../workspace/TaskPane'

/** How long Undo is offered before a chat's conversation is deleted on its host. */
export const CLEAR_UNDO_MS = 5000

/**
 * Says the chat is cleared and offers Undo, and only asks the host to clear it once Undo was not taken: the host
 * deletes the conversation for good, so nothing is sent before the person had their chance to take it back.
 */
export function clearAfterUndo(clear: () => Promise<unknown>, wait = CLEAR_UNDO_MS): void {
  const timer = setTimeout(() => {
    notify.close(toast)
    clear().catch((error: unknown) => notifyError(errorText(error), t('Could not clear the conversation')))
  }, wait)
  const toast = notify.add({
    timeout: wait,
    title: t('Conversation cleared'),
    actionProps: {
      children: t('Undo'),
      onClick: () => {
        clearTimeout(timer)
        notify.close(toast)
      },
    },
  })
}
