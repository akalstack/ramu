import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import { snoozeUntil, type SnoozeChoice } from '@ramu/shared/reminders'
import { invokeOn } from '../ipc'
import { t } from '../i18n'

type RoutineReminder = NeedsYouNotice & { scheduleId: string }

/** Done: the routine moves on to its next time (or finishes), and the reminder leaves every device. */
export async function finishReminder(host: string, notice: RoutineReminder) {
  await invokeOn(host, 'schedules.markDone', notice.scheduleId)
  await invokeOn(host, 'notices.dismiss', notice.id)
}

/** Snooze: the routine reminds again at the chosen time, and this reminder leaves every device until then. */
export async function snoozeReminder(host: string, notice: RoutineReminder, choice: SnoozeChoice) {
  await invokeOn(host, 'schedules.snooze', notice.scheduleId, snoozeUntil(choice, Date.now()))
  await invokeOn(host, 'notices.dismiss', notice.id)
}

/** The snooze choices, in the order a menu offers them. */
export const snoozeChoices = (): { choice: SnoozeChoice; label: string }[] => [
  { choice: 'hour', label: t('In 1 hour') },
  { choice: 'tomorrow', label: t('Tomorrow at 9:00') },
  { choice: 'next-week', label: t('Next week') },
]
