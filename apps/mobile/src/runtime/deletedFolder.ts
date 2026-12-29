import {
  folderProblem,
  restoredText,
  type FolderChoice,
  type FolderOutcome,
  type ProjectFolder,
  type RestoredFolder,
} from '@ramu/shared/projectFolder'
import { NO_PROJECT } from '@ramu/shared/types'
import type { TranslationValues } from '@ramu/shared/i18n'
import { failed } from './feedback'
import { unknownCall } from './mediaCopy'
import { showError, showToast } from './toast'

type Say = (text: string, values?: TranslationValues) => string

/** The project's own folder; null without one, and for a host that does not say what becomes of it. */
export async function readFolder(
  read: () => Promise<ProjectFolder | null>,
  projectId: string | undefined,
): Promise<ProjectFolder | null> {
  if (projectId !== NO_PROJECT) return null
  try {
    return await read()
  } catch (error) {
    if (unknownCall(error)) return null
    throw error
  }
}

/** Puts a folder in the trash back where it was and says how that went. */
export async function restoreFolder(restore: () => Promise<RestoredFolder>, say: Say): Promise<void> {
  try {
    const result = await restore()
    if (result.state === 'taken') showError(restoredText(result, say), { again: true })
    else showToast(restoredText(result, say), undefined, { success: true })
  } catch (error) {
    failed(error)
  }
}

/** After a project is deleted: offers its folder back, or says where it is when it did not go as chosen. */
export function tellFolder(
  outcome: FolderOutcome | null | undefined,
  chosen: FolderChoice | undefined,
  restore: (stepId: string) => Promise<RestoredFolder>,
  say: Say,
): void {
  const problem = folderProblem(outcome, chosen, say)
  if (problem) return showError(problem, { again: true })
  const stepId = outcome?.state === 'trashed' ? outcome.stepId : undefined
  if (stepId)
    showToast(say('Deleted. Its folder is in the trash.'), {
      label: say('Restore folder'),
      run: () => void restoreFolder(() => restore(stepId), say),
    })
}
