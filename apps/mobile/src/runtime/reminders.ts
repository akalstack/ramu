// Routine reminders in Needs you. No React Native in here, so it is unit tested.
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { SnoozeChoice } from '@ramu/shared/reminders'
import type { Say } from './briefText'

export type ReminderEntry = { host: string; notice: NeedsYouNotice }

/** The reminders among each host's notices, newest first, each with its host. */
export const reminderEntries = (
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>,
): ReminderEntry[] =>
  Object.entries(notices)
    .flatMap(([host, list]) =>
      (list ?? []).filter((notice) => notice.kind === 'reminder').map((notice) => ({ host, notice })),
    )
    .sort((a, b) => b.notice.at - a.notice.at)

/** A reminder's snooze choices, in the order the sheet offers them, as the desktop's menu names them. */
export const snoozeChoices = (say: Say): { choice: SnoozeChoice; label: string }[] => [
  { choice: 'hour', label: say('In 1 hour') },
  { choice: 'tomorrow', label: say('Tomorrow at 9:00') },
  { choice: 'next-week', label: say('Next week') },
]

/** What pinned artifacts raised with their notify capability, newest first, each with its host. */
export const artifactNoticeEntries = (
  notices: Readonly<Record<string, readonly NeedsYouNotice[] | undefined>>,
): ReminderEntry[] =>
  Object.entries(notices)
    .flatMap(([host, list]) =>
      (list ?? [])
        .filter((notice) => notice.kind === 'artifact' && notice.artifactId)
        .map((notice) => ({ host, notice })),
    )
    .sort((a, b) => b.notice.at - a.notice.at)
