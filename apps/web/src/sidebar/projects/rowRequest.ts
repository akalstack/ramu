import type { Task, ThreadInputRequest } from '@ramu/shared/types'
import { t } from '../../i18n'

/** The request a thread's row names: the most urgent one it waits on, approvals first, or null while it waits on none. */
export function rowRequest(task: Pick<Task, 'inputSummary' | 'doneAt' | 'status'>): ThreadInputRequest | null {
  if (task.doneAt || task.status === 'archived') return null
  return task.inputSummary?.requests[0] ?? null
}

/** What the row's second line says the thread waits for: the request itself, or its kind when it has no words. */
export const rowRequestText = (request: ThreadInputRequest) =>
  request.title ||
  (request.kind === 'approval' ? t('Approval') : request.kind === 'connector' ? t('Connector request') : t('Question'))
