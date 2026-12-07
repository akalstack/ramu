import type { ChatGoal } from '@ramu/shared/types'
import { goalState, type GoalState } from '@ramu/shared/chat/goalHold'
import type { CheckOutcome, QuickOutcome } from '@ramu/shared/chat/goalHistory'

/**
 * The goal bar's status names, as English translation keys. A provider's usage limit is "Limit reached" and a goal the
 * user paused is "Goal paused": the two read differently because one resumes by itself and the other never does.
 */
export const GOAL_LABELS: Record<GoalState, string> = {
  active: 'Working toward goal',
  completed: 'Goal completed',
  blocked: 'Goal needs input',
  paused: 'Goal paused',
  'turn-limit': 'Goal turn limit reached',
  limit: 'Limit reached',
}

/** The status name for a goal: a limit hold and a user pause share the paused status but read differently. */
export const goalLabel = (goal: Pick<ChatGoal, 'status' | 'pausedBy'>) => GOAL_LABELS[goalState(goal)]

export { GOAL_NOTE_LABELS } from '@ramu/shared/chat/goalHistory'

/** How a verification run ended, as a translation key and its values. */
/** How the latest quick check ended, as a translation key, for its one quiet line. */
export function quickOutcomeCopy(outcome: QuickOutcome): [key: string, values?: Record<string, string | number>] {
  return outcome.kind === 'skipped' ? ['Skipped, host busy'] : checkOutcomeCopy(outcome)
}

export function checkOutcomeCopy(outcome: CheckOutcome): [key: string, values?: Record<string, string | number>] {
  switch (outcome.kind) {
    case 'passed':
      return ['Passed']
    case 'timed-out':
      return ['Timed out']
    case 'unrunnable':
      return ['Could not run']
    case 'exit':
      return ['Exit code {0}', { '0': outcome.code }]
    default:
      return ['Failed']
  }
}

/** The longest verification command the server accepts. */
export const VERIFY_LIMIT = 2000

/** What saving the verification field means: blank or `off` removes the command, and an unchanged value saves nothing. */
export function verifyDraft(
  draft: string,
  current: string | undefined,
): { command: string | null; changed: boolean; tooLong: boolean } {
  const text = draft.trim()
  const command = !text || /^off$/i.test(text) ? null : text
  return { command, changed: (command ?? '') !== (current ?? ''), tooLong: text.length > VERIFY_LIMIT }
}
