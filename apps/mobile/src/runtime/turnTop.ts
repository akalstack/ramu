import { workingHeadline } from '@ramu/shared/chat/turnHeadline'
import type { TranscriptItem } from './types'

type Summary = Extract<TranscriptItem, { kind: 'summary' }>

const TURN_TOP = 'turn-top:'

/**
 * The top of a turn the host has not reported yet, from the moment a message goes out: a row of the list shaped as the
 * counting row the turn's own headline takes once it arrives, which then takes this row's key (see `summaryAliases`).
 * Drawn in the list's footer instead, it left the footer in the same update the turn's row joined the list, and the list
 * measures the two apart: the end moved up for a frame and back. It is named after the message that starts the turn,
 * so it keeps its key while that message goes from this phone to the host. Without `since` (the host has not taken the
 * message yet) it does not count.
 */
export function turnTopRow(
  sentKey: string,
  say: Parameters<typeof workingHeadline>[0],
  since: number | undefined,
  goal = false,
): Summary {
  return {
    kind: 'summary',
    id: `${TURN_TOP}${sentKey}`,
    label: workingHeadline(say, { goal }),
    ...(since === undefined ? {} : { running: { since, text: workingHeadline(say, { elapsed: '{0}', goal }) } }),
    items: [],
  }
}

/** The line at the top of the turn at work: its counting row, or the row drawn before the host reported the turn. */
export const turnClockRow = (rows: readonly { kind: string; id: string }[]): Summary | undefined =>
  (rows as readonly TranscriptItem[]).find(
    (row): row is Summary => row.kind === 'summary' && (!!row.running || row.id.startsWith(TURN_TOP)),
  )

/**
 * Keys for summary rows that took the place of rows on screen. A finished turn folds its steps into one summary row,
 * which takes the key of the first step it replaces, and a running turn's counting row takes the key of the turn top
 * drawn before it: either way the list knows the row's size at once instead of laying it out at an estimate and moving
 * the end when it is measured. A message on its way keeps its own key for the host's copy, so none is taken from it.
 */
export function summaryAliases(
  rows: readonly TranscriptItem[],
  shownKeys: readonly string[],
  rowKey: (row: TranscriptItem) => string,
  aliased: (id: string) => boolean,
): Map<string, string> {
  const found = new Map<string, string>()
  const keysNow = new Set(rows.map(rowKey))
  rows.forEach((row, index) => {
    if (row.kind !== 'summary' || aliased(row.id)) return
    const previous = rows[index - 1]
    const before = previous ? (found.get(previous.id) ?? rowKey(previous)) : null
    const at = before === null ? 0 : shownKeys.indexOf(before) + 1
    const replaced = at > 0 || before === null ? shownKeys[at] : undefined
    if (replaced && !keysNow.has(replaced) && !replaced.startsWith('pending:')) found.set(row.id, replaced)
  })
  return found
}
