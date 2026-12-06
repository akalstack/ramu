import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { errorText } from '../lib/errors'
import { t } from '../i18n'

/**
 * Makes a change that is already saved undoable for a few seconds: `change` saves it and returns how to put it back.
 * `undone` runs after Undo, so a screen still open can show the old value again.
 */
export async function changeWithUndo(
  title: string,
  change: () => Promise<() => Promise<void>>,
  undone?: () => void,
): Promise<void> {
  const undo = await change()
  notify.add({
    timeout: TOAST_MS.info,
    title,
    actionProps: {
      children: t('Undo'),
      onClick: () =>
        void undo()
          .then(() => undone?.())
          // A toast rather than the error list, which needs the workspace this module stays free of.
          .catch((reason: unknown) => notify.add({ type: 'error', title: errorText(reason), timeout: TOAST_MS.error })),
    },
  })
}
