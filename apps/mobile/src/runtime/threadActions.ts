import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { translate } from '@ramu/shared/i18n'
import type { Store } from './store'
import { showError } from './toast'

/**
 * A quick thread action on the phone (done, pin, archive, rename, an answer): the row changes at once and the host
 * confirms after. When the host refuses, the row goes back and a toast says so, with Try again. Resolves true once the
 * host has it; a repeat with the same `key` while one is on its way joins it instead of running again.
 */
export async function runChatAction(
  store: () => Pick<Store, 'changeChat' | 'language'>,
  chatId: string,
  patch: ThreadPatch,
  call: () => Promise<unknown>,
  key?: string,
): Promise<boolean> {
  try {
    await store().changeChat(chatId, patch, call, key)
    return true
  } catch (error) {
    if (error instanceof ActionCancelled) return false
    const reason = translate(store().language, error instanceof Error ? error.message : String(error))
    showError(`${translate(store().language, 'Could not update thread')}: ${reason}`, {
      again: true,
      action: { label: 'tryAgain', run: () => void runChatAction(store, chatId, patch, call, key) },
    })
    return false
  }
}
