import { pauseProject, type PauseButton } from '@ramu/shared/chat/chatPause'
import { notify } from '@/components/app-toaster'
import { t } from '../i18n'
import { notifyError } from '../chat/Notifications'
import { TOAST_MS } from '../chat/notificationCenter'
import type { useHost } from './HostProvider'
import { errorText } from './TaskPane'

/** Pauses a project, then says so with Undo: the button is easily pressed by mistake, and everything under it stops. */
export async function pauseWithUndo(
  invoke: ReturnType<typeof useHost>['invoke'],
  taskId: string,
  button: PauseButton,
): Promise<void> {
  await pauseProject(invoke, taskId, button)
  notify.add({
    timeout: TOAST_MS.info,
    title: t('Project paused'),
    actionProps: {
      children: t('Undo'),
      onClick: () => void invoke('chats.resume', taskId).catch((error: unknown) => notifyError(errorText(error))),
    },
  })
}
