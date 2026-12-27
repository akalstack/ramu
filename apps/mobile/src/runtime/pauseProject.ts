import { pauseProject, type PauseButton } from '@ramu/shared/chat/chatPause'
import { showError, showToast } from './toast'
import type { Store } from './store'

/** Pauses a project, then says so with Undo: the button is easily pressed by mistake, and everything under it stops. */
export async function pauseWithUndo(
  { invoke }: Pick<Store, 'invoke'>,
  host: string,
  taskId: string,
  button: PauseButton,
): Promise<void> {
  await pauseProject((method, ...args) => invoke(host, method, ...args), taskId, button)
  showToast('projectPaused', {
    label: 'undo',
    run: () =>
      void invoke(host, 'chats.resume', taskId).catch((error: unknown) =>
        showError(error instanceof Error ? error.message : String(error), { again: true }),
      ),
  })
}
