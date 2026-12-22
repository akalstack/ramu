import type { Merge, Sheet } from './workbook'

const ROW_HEIGHT = 24
const COLUMN_WIDTH = 72
export const HEADER_HEIGHT = 26
/** Empty rows and columns drawn past the last filled one, and the fewest there are, so a small sheet fills the pane. */
const SPARE_ROWS = 20
const SPARE_COLUMNS = 6
const LEAST_ROWS = 100
const LEAST_COLUMNS = 26
/** The browser stops laying out boxes near 33 million pixels tall. */
const MAX_HEIGHT = 30_000_000

/** Where each row and column starts, in pixels; the last entry is the end. */
export interface SheetLayout {
  tops: Float64Array
  lefts: Float64Array
}

export function layoutSheet(sheet: Sheet): SheetLayout {
  const rows = Math.min(1_048_576, Math.max(LEAST_ROWS, sheet.rowCount + SPARE_ROWS))
  const tops = new Float64Array(rows + 1)
  let count = 0
  while (count < rows && tops[count]! < MAX_HEIGHT) {
    tops[count + 1] = tops[count]! + (sheet.heights.get(count) ?? ROW_HEIGHT)
    count += 1
  }
  const columns = Math.min(16_384, Math.max(LEAST_COLUMNS, sheet.columnCount + SPARE_COLUMNS))
  const lefts = new Float64Array(columns + 1)
  for (let at = 0; at < columns; at += 1) lefts[at + 1] = lefts[at]! + (sheet.widths.get(at) ?? COLUMN_WIDTH)
  return { tops: count < rows ? tops.slice(0, count + 1) : tops, lefts }
}

/** The row or column that `at` falls in. */
export function indexAt(starts: Float64Array, at: number): number {
  let low = 0
  let high = starts.length - 2
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (starts[middle]! <= at) low = middle
    else high = middle - 1
  }
  return Math.max(0, low)
}

/** First and one past the last. */
export type Range = [from: number, to: number]

/** The rows or columns touching the stretch from `start` to `end`, and a few beyond it for the next frame. */
export function rangeIn(starts: Float64Array, start: number, end: number, first: number, extra: number): Range {
  const from = Math.max(first, indexAt(starts, start) - extra)
  return [from, Math.max(from, Math.min(starts.length - 1, indexAt(starts, end) + 1 + extra))]
}

/** How many of the sheet's fixed rows or columns stay in place: all or, when they would fill the view, none. */
export const frozenThatFit = (starts: Float64Array, frozen: number, room: number) =>
  frozen > 0 && frozen < starts.length && starts[frozen]! <= room * 0.6 ? frozen : 0

/** The merged cells that reach into a range, wherever they start. */
export const mergesIn = (merges: Merge[], rows: Range, columns: Range) =>
  merges.filter(
    (merge) =>
      merge.row < rows[1] &&
      merge.row + merge.rows > rows[0] &&
      merge.column < columns[1] &&
      merge.column + merge.columns > columns[0],
  )

/** Whether dark text reads better than light on a `#rrggbb` fill. */
export function darkTextOn(fill: string): boolean {
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(fill.slice(at, at + 2), 16))
  return red! * 0.299 + green! * 0.587 + blue! * 0.114 > 140
}
