// The goal's quick check after each turn, as its sheet shows it with the switch that turns it off for this goal. No
// React Native in here, so it is unit tested.
import { quickCheckState, type QuickOutcome } from '@ramu/shared/chat/goalHistory'
import type { ChatGoal } from '@ramu/shared/types'

type Copy = [key: string, values?: Record<string, string | number>]

/** How a quick check ended, as an English copy key and its values. */
export function quickOutcomeCopy(outcome: QuickOutcome): Copy {
  switch (outcome.kind) {
    case 'skipped':
      return ['Skipped, host busy']
    case 'passed':
      return ['Passed']
    case 'timed-out':
      return ['Timed out']
    case 'unrunnable':
      return ['Could not run']
    case 'exit':
      return ['Exit code {0}', { 0: outcome.code }]
    default:
      return ['Failed']
  }
}

/**
 * The quick check's line: its command, whether it is on, how the latest run ended (and when) and whether that is a
 * failure. Null when the project's ramu.json names no quick check.
 */
export function goalQuickLine(goal: Pick<ChatGoal, 'quick' | 'quickCheck' | 'quickCommand'>) {
  const command = goal.quickCommand ?? goal.quick?.command
  if (!command) return null
  const on = goal.quickCheck !== false
  const latest = quickCheckState(goal)
  return {
    command,
    on,
    latest: latest ? { copy: quickOutcomeCopy(latest.outcome), at: latest.at } : null,
    failed: !!latest && latest.outcome.kind !== 'passed' && latest.outcome.kind !== 'skipped',
  }
}

/** The goal with its quick check turned on or off, shown before the host answers. */
export const withQuickCheck = <G extends Pick<ChatGoal, 'quickCheck'>>(goal: G, on: boolean): G => ({
  ...goal,
  quickCheck: on,
})
