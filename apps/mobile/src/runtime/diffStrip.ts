import { adjacentChange, type DiffChange, type OverviewMark } from '@ramu/shared/review/diffOverview'

/** Rows left showing above a change a jump lands on, so the lines leading into it read first. */
const CONTEXT_ROWS = 2

/** Where a diff's rows sit in its scroll view: the first row's offset and the one height every row has. */
export interface DiffRows {
  top: number
  rowHeight: number
}

/** The scroll offset that shows `change` a little below the top of the view. */
export function changeOffset(change: Pick<DiffChange, 'start'>, rows: DiffRows, maxOffset: number): number {
  return Math.min(Math.max(0, maxOffset), Math.max(0, rows.top + (change.start - CONTEXT_ROWS) * rows.rowHeight))
}

/**
 * The change Next or Previous goes to from scroll offset `offset`. While the view is still where the last jump left it,
 * it steps from that change, so the last changes of a file, which cannot scroll to the top, are still reached in turn.
 */
export function stepChange(
  changes: readonly DiffChange[],
  direction: 'next' | 'previous',
  offset: number,
  rows: DiffRows,
  last: { index: number; offset: number } | null,
): number {
  if (last && Math.abs(offset - last.offset) < rows.rowHeight) {
    const index = last.index + (direction === 'next' ? 1 : -1)
    return index >= 0 && index < changes.length ? index : -1
  }
  const row = Math.round((offset - rows.top) / rows.rowHeight) + CONTEXT_ROWS
  return adjacentChange(changes, row, direction)
}

/**
 * The change a tap on the strip goes to: the first change of the mark nearest the tap, if one lies within `slopPx` of
 * it, so a finger finds a thin mark; -1 when the tap was on empty track.
 */
export function tappedChange(marks: readonly OverviewMark[], y: number, trackPx: number, slopPx: number): number {
  let best = -1,
    distance = Infinity
  for (const mark of marks) {
    const top = mark.top * trackPx,
      bottom = mark.bottom * trackPx
    const away = y < top ? top - y : y > bottom ? y - bottom : 0
    if (away <= slopPx && away < distance) {
      best = mark.changes[0] ?? -1
      distance = away
    }
  }
  return best
}
