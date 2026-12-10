/**
 * Where a drawn diff's changes sit, for the overview strip beside it and its Previous/Next change controls. Positions
 * are row indexes into the drawn rows, so a virtualized or uniformly sized list scrolls to them without measuring.
 */

/** A drawn diff row: an added or removed line, or anything else (context, a hunk header, a folded run). */
export interface OverviewRow {
  type: string
  old?: number
  new?: number
}

/** One run of consecutive added and removed rows. */
export interface DiffChange {
  /** The first and last row of the run, inclusive. */
  start: number
  end: number
  added: number
  removed: number
  /** The lines the run covers: the new version's when it adds any, else the old version's. */
  firstLine?: number
  lastLine?: number
}

type ChangeTone = 'add' | 'remove' | 'modify'

/** A mark on the strip, as fractions of its height, standing for one or more changes drawn too close to tell apart. */
export interface OverviewMark {
  top: number
  bottom: number
  tone: ChangeTone
  /** Indexes into the changes, in order; a jump goes to the first. */
  changes: number[]
  added: number
  removed: number
}

/** The runs of added and removed rows, in order. */
export function diffChanges(rows: readonly OverviewRow[]): DiffChange[] {
  const runs: { change: DiffChange; oldLines: number[]; newLines: number[] }[] = []
  let current: (typeof runs)[number] | null = null
  rows.forEach((row, index) => {
    const added = row.type === 'add',
      removed = row.type === 'del'
    if (!added && !removed) {
      current = null
      return
    }
    if (!current) {
      current = { change: { start: index, end: index, added: 0, removed: 0 }, oldLines: [], newLines: [] }
      runs.push(current)
    }
    current.change.end = index
    if (added) {
      current.change.added++
      if (row.new !== undefined) current.newLines.push(row.new)
    } else {
      current.change.removed++
      if (row.old !== undefined) current.oldLines.push(row.old)
    }
  })
  return runs.map(({ change, oldLines, newLines }) => {
    const lines = newLines.length ? newLines : oldLines
    return lines.length ? { ...change, firstLine: lines[0], lastLine: lines[lines.length - 1] } : change
  })
}

const changeTone = (change: Pick<DiffChange, 'added' | 'removed'>): ChangeTone =>
  change.added && change.removed ? 'modify' : change.added ? 'add' : 'remove'

/**
 * The strip's marks for a track `trackPx` tall. A mark is at least `minPx` tall, and marks closer than `gapPx` merge,
 * so a long file's many small changes stay tappable and the strip draws a bounded number of marks.
 */
export function overviewMarks(
  changes: readonly DiffChange[],
  rowCount: number,
  trackPx: number,
  { gapPx = 2, minPx = 2 }: { gapPx?: number; minPx?: number } = {},
): OverviewMark[] {
  if (rowCount <= 0 || trackPx <= 0) return []
  const min = Math.min(1, minPx / trackPx),
    gap = gapPx / trackPx
  const marks: OverviewMark[] = []
  changes.forEach((change, index) => {
    let top = change.start / rowCount,
      bottom = Math.max((change.end + 1) / rowCount, top + min)
    if (bottom > 1) {
      bottom = 1
      top = Math.max(0, 1 - min)
    }
    const last = marks[marks.length - 1]
    if (last && top - last.bottom < gap) {
      last.bottom = Math.max(last.bottom, bottom)
      last.changes.push(index)
      last.added += change.added
      last.removed += change.removed
      last.tone = changeTone(last)
      return
    }
    marks.push({
      top,
      bottom,
      tone: changeTone(change),
      changes: [index],
      added: change.added,
      removed: change.removed,
    })
  })
  return marks
}

/**
 * The change Next or Previous goes to from `row`, the row the reader is at (the top of the view, past any margin the
 * jump leaves above a change); -1 when there is none that way.
 */
export function adjacentChange(changes: readonly DiffChange[], row: number, direction: 'next' | 'previous'): number {
  if (direction === 'next') return changes.findIndex((change) => change.start > row)
  return changes.findLastIndex((change) => change.start < row)
}

/** The visible part of the rows as fractions of the strip, for its viewport thumb. */
export function overviewThumb(offset: number, viewport: number, content: number): { top: number; bottom: number } {
  if (content <= 0 || viewport >= content) return { top: 0, bottom: 1 }
  const top = Math.min(1, Math.max(0, offset / content))
  return { top, bottom: Math.min(1, top + viewport / content) }
}
