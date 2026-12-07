import type { ChoreStep } from '@ramu/shared/types'
import { t } from '../i18n'

/** What a chore step did, in a few words. */
export const stepCount = (step: ChoreStep) =>
  step.kind === 'trash'
    ? t(step.count === 1 ? '1 item to the trash' : '{0} items to the trash', { 0: step.count })
    : t(step.count === 1 ? '1 file backed up' : '{0} files backed up', { 0: step.count })
