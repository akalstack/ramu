import {
  folderProblem,
  restoredText,
  type FolderChoice,
  type FolderOutcome,
  type RestoredFolder,
} from '@ramu/shared/projectFolder'
import { notify } from '@/components/app-toaster'
import { notifyError } from './Notifications'
import { TOAST_MS } from './notificationCenter'
import { t } from '../i18n'
import { errorText } from '../lib/errors'

/** Puts a folder in the trash back where it was and says how that went; true once it is back. */
export async function restoreFolder(restore: () => Promise<RestoredFolder>): Promise<boolean> {
  try {
    const result = await restore()
    const text = restoredText(result, t)
    if (result.state === 'taken') notifyError(text)
    else notify.add({ timeout: TOAST_MS.info, title: text })
    return result.state === 'restored'
  } catch (error) {
    notifyError(errorText(error))
    return false
  }
}

/** After a project is deleted: offers its folder back, or says where it is when it did not go as chosen. */
export function tellFolder(
  outcome: FolderOutcome | null | undefined,
  chosen: FolderChoice | undefined,
  restore: (stepId: string) => Promise<RestoredFolder>,
): void {
  const problem = folderProblem(outcome, chosen, t)
  if (problem) return notifyError(problem)
  const stepId = outcome?.state === 'trashed' ? outcome.stepId : undefined
  if (!stepId) return
  notify.add({
    timeout: TOAST_MS.info,
    title: t('Deleted. Its folder is in the trash.'),
    actionProps: { children: t('Restore folder'), onClick: () => void restoreFolder(() => restore(stepId)) },
  })
}
