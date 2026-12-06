import { ActionCancelled, type ThreadPatch } from '@ramu/shared/chat/pendingChanges'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { t } from '../i18n'
import { errorText } from '../lib/errors'
import type { WorkspaceApi } from './workspace'

/**
 * A quick thread action (done, pin, archive, rename, delete, an answer from the list): the row changes at once and the
 * host confirms after. When the host refuses, the row goes back and a toast says so, with Retry. Resolves true once the
 * host has it; a repeat with the same `key` while one is on its way joins it instead of running again.
 */
export async function runThreadAction(
  store: Pick<WorkspaceApi, 'changeThread'>,
  taskId: string,
  patch: ThreadPatch,
  call: () => Promise<unknown>,
  key?: string,
): Promise<boolean> {
  try {
    await store.changeThread(taskId, patch, call, key)
    return true
  } catch (error) {
    if (error instanceof ActionCancelled) return false
    notify.add({
      type: 'error',
      timeout: TOAST_MS.error,
      title: t('Could not update thread'),
      description: errorText(error),
      actionProps: {
        children: t('Retry'),
        onClick: () => void runThreadAction(store, taskId, patch, call, key),
      },
    })
    return false
  }
}
