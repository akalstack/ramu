import type { HeldThread } from '@ramu/shared/threadCleanup'
import { t } from '../i18n'

/** Why cleanup held a thread and what it would have done. */
export function heldDetail(held: HeldThread): string {
  return [
    held.reason === 'uncommitted' ? t('Uncommitted changes') : t('Commits not pushed'),
    held.due === 'archive' ? t('Due to be archived') : t('Due to be deleted'),
  ].join(' · ')
}
