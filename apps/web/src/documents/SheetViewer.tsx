import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { ViewerNavButton } from '../chat/ViewerDialog'
import type { DocumentProps } from './documentProps'
import { OfficeError } from './officeArchive'
import { readOffice } from './readOffice'
import {
  darkTextOn,
  frozenThatFit,
  HEADER_HEIGHT,
  layoutSheet,
  mergesIn,
  rangeIn,
  type Range,
  type SheetLayout,
} from './sheetLayout'
import { columnName, type CellLook, type Sheet, type SheetCell, type Workbook } from './workbook'

/** Rows and columns drawn beyond what is in view, so a scroll does not show gaps. */
const EXTRA = 6

/** A workbook's sheets, or a delimited file's table, read-only. Only the cells in view are drawn. */
export default function SheetViewer({
  bytes,
  name,
  navigation,
  onState,
  delimited = false,
}: DocumentProps & { delimited?: boolean }) {
  useLanguage()
  const [book, setBook] = useState<Workbook | null>(null)
  // By name, so a sheet added before it does not change which one is read.
  const [chosen, setChosen] = useState<string | null>(null)
  const places = useRef(new Map<string, { top: number; left: number }>())
  const report = useRef(onState)
  useEffect(() => {
    report.current = onState
  })
  useEffect(() => {
    const stop = new AbortController()
    readOffice(delimited ? 'table' : 'sheet', bytes, stop.signal).then(
      (answer) => {
        if (stop.signal.aborted || !('book' in answer)) return
        setBook(answer.book)
        report.current({ ready: true })
      },
      (error: unknown) => {
        if (!stop.signal.aborted) report.current({ problem: error instanceof OfficeError ? error.problem : 'broken' })
      },
    )
    return () => stop.abort()
  }, [bytes, delimited])
  if (!book) return null
  const sheet = book.sheets.find((entry) => entry.name === chosen) ?? book.sheets[0]
  const choose = (next: Sheet | undefined) => {
    if (next) setChosen(next.name)
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      {sheet && (sheet.rowCount > 0 || sheet.merges.length > 0) ? (
        <SheetGrid
          key={sheet.name}
          sheet={sheet}
          looks={book.looks}
          label={sheet.name || name}
          place={places.current.get(sheet.name)}
          onPlace={(place) => places.current.set(sheet.name, place)}
        />
      ) : (
        <p className="m-auto text-control text-muted-foreground" role="status">
          {t('This sheet is empty.')}
        </p>
      )}
      {sheet?.cut && (
        <p className="m-0 flex-none px-3 py-1.5 text-caption text-muted-foreground" role="status">
          {t('This file is very long. Only its first part is shown.')}
        </p>
      )}
      {(!delimited || (navigation && navigation.count > 1)) && (
        <div className="flex flex-none items-center gap-1 px-2 py-1.5">
          <div
            role="tablist"
            aria-label={t('Sheets')}
            className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]"
            onKeyDown={(event) => {
              const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
              if (!step || !sheet) return
              event.preventDefault()
              event.stopPropagation()
              const next = book.sheets.indexOf(sheet) + step
              choose(book.sheets[next])
              event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus()
            }}
          >
            {!delimited &&
              book.sheets.map((entry, index) => (
                <Button
                  key={index}
                  variant="ghost"
                  size="sm"
                  role="tab"
                  aria-selected={entry === sheet}
                  tabIndex={entry === sheet ? 0 : -1}
                  className={cn(
                    'max-w-52 flex-none',
                    entry === sheet ? 'bg-fill text-foreground' : 'text-muted-foreground',
                  )}
                  onClick={() => choose(entry)}
                >
                  <span className="truncate">{entry.name}</span>
                </Button>
              ))}
          </div>
          {navigation && navigation.count > 1 && (
            <>
              <ViewerNavButton
                direction={-1}
                label={navigation.previousLabel}
                disabled={navigation.index <= 0}
                onClick={() => navigation.onStep(-1)}
              />
              <ViewerNavButton
                direction={1}
                label={navigation.nextLabel}
                disabled={navigation.index >= navigation.count - 1}
                onClick={() => navigation.onStep(1)}
              />
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SheetGrid({
  sheet,
  looks,
  label,
  place,
  onPlace,
}: {
  sheet: Sheet
  looks: CellLook[]
  label: string
  place?: { top: number; left: number }
  onPlace: (place: { top: number; left: number }) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const layout = useMemo(() => layoutSheet(sheet), [sheet])
  const [view, setView] = useState({ top: 0, left: 0, width: 0, height: 0 })
  const { tops, lefts } = layout
  // Room for the last row's number.
  const gutter = Math.max(40, String(tops.length - 1).length * 8 + 16)

  useEffect(() => {
    const element = scroller.current!
    if (place) element.scrollTo({ ...place, behavior: 'instant' })
    const measure = () =>
      setView({
        top: element.scrollTop,
        left: element.scrollLeft,
        width: element.clientWidth,
        height: element.clientHeight,
      })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the place is where this sheet was left, read once as it opens
  }, [])

  const frozenRows = frozenThatFit(tops, sheet.frozenRows, view.height - HEADER_HEIGHT)
  const frozenColumns = frozenThatFit(lefts, sheet.frozenColumns, view.width - gutter)
  const topHeight = HEADER_HEIGHT + tops[frozenRows]!
  const leftWidth = gutter + lefts[frozenColumns]!
  const [firstRow, endRow] = rangeIn(
    tops,
    view.top + tops[frozenRows]!,
    view.top + view.height - HEADER_HEIGHT,
    frozenRows,
    EXTRA,
  )
  const [firstColumn, endColumn] = rangeIn(
    lefts,
    view.left + lefts[frozenColumns]!,
    view.left + view.width - gutter,
    frozenColumns,
    EXTRA,
  )
  const pane = (rows: Range, columns: Range) => (
    <Cells
      sheet={sheet}
      looks={looks}
      layout={layout}
      firstRow={rows[0]}
      endRow={rows[1]}
      firstColumn={columns[0]}
      endColumn={columns[1]}
      originTop={rows[0] < frozenRows ? 0 : tops[frozenRows]!}
      originLeft={columns[0] < frozenColumns ? 0 : lefts[frozenColumns]!}
    />
  )
  const heads = ([from, to]: Range, origin: number) =>
    Array.from({ length: to - from }, (_, index) => from + index).map((column) => (
      <Head
        key={column}
        style={{ left: lefts[column]! - origin, width: widthOf(lefts, column), height: HEADER_HEIGHT }}
      >
        {columnName(column)}
      </Head>
    ))
  const numbers = ([from, to]: Range, origin: number) =>
    Array.from({ length: to - from }, (_, index) => from + index).map((row) => (
      <Head key={row} style={{ top: tops[row]! - origin, height: widthOf(tops, row), width: gutter }}>
        {row + 1}
      </Head>
    ))
  return (
    <div
      ref={scroller}
      role="grid"
      aria-label={label}
      aria-rowcount={sheet.rowCount}
      aria-colcount={sheet.columnCount}
      aria-readonly
      tabIndex={0}
      className="min-h-0 min-w-0 flex-1 overflow-auto text-caption outline-none"
      onScroll={(event) => {
        const { scrollTop: top, scrollLeft: left } = event.currentTarget
        onPlace({ top, left })
        setView((current) => ({ ...current, top, left }))
      }}
    >
      <div
        className="grid"
        style={{
          gridTemplateColumns: `${leftWidth}px ${lefts.at(-1)! - lefts[frozenColumns]!}px`,
          gridTemplateRows: `${topHeight}px ${tops.at(-1)! - tops[frozenRows]!}px`,
        }}
      >
        <div className="sticky top-0 left-0 z-3 overflow-hidden bg-surface shadow-[1px_1px_0_var(--line)]">
          <div aria-hidden="true">
            <div className="absolute top-0" style={{ left: gutter }}>
              {heads([0, frozenColumns], 0)}
            </div>
            <div className="absolute left-0" style={{ top: HEADER_HEIGHT }}>
              {numbers([0, frozenRows], 0)}
            </div>
          </div>
          <div className="absolute" style={{ left: gutter, top: HEADER_HEIGHT }}>
            {pane([0, frozenRows], [0, frozenColumns])}
          </div>
        </div>
        <div className="sticky top-0 z-2 overflow-hidden bg-surface shadow-[0_1px_0_var(--line)]">
          <div aria-hidden="true">{heads([firstColumn, endColumn], lefts[frozenColumns]!)}</div>
          <div className="absolute left-0" style={{ top: HEADER_HEIGHT }}>
            {pane([0, frozenRows], [firstColumn, endColumn])}
          </div>
        </div>
        <div className="sticky left-0 z-1 overflow-hidden bg-surface shadow-[1px_0_0_var(--line)]">
          <div aria-hidden="true">{numbers([firstRow, endRow], tops[frozenRows]!)}</div>
          <div className="absolute top-0" style={{ left: gutter }}>
            {pane([firstRow, endRow], [0, frozenColumns])}
          </div>
        </div>
        <div className="relative overflow-hidden">{pane([firstRow, endRow], [firstColumn, endColumn])}</div>
      </div>
    </div>
  )
}

const widthOf = (starts: Float64Array, at: number, span = 1) =>
  starts[Math.min(starts.length - 1, at + span)]! - starts[at]!

function Head({ style, children }: { style: CSSProperties; children: ReactNode }) {
  return (
    <div
      className="absolute flex items-center justify-center overflow-hidden text-muted-foreground tabular-nums select-none"
      style={style}
    >
      {children}
    </div>
  )
}

/** The cells of one part of the sheet, placed from that part's own corner. */
const Cells = memo(function Cells({
  sheet,
  looks,
  layout: { tops, lefts },
  firstRow,
  endRow,
  firstColumn,
  endColumn,
  originTop,
  originLeft,
}: {
  sheet: Sheet
  looks: CellLook[]
  layout: SheetLayout
  firstRow: number
  endRow: number
  firstColumn: number
  endColumn: number
  originTop: number
  originLeft: number
}) {
  if (firstRow >= endRow || firstColumn >= endColumn) return null
  const merges = mergesIn(sheet.merges, [firstRow, endRow], [firstColumn, endColumn])
  const cell = (row: number, column: number, found: SheetCell | undefined, rows = 1, columns = 1) => {
    const look = found?.look === undefined ? undefined : looks[found.look]
    const width = widthOf(lefts, column, columns)
    const height = widthOf(tops, row, rows)
    if (!width || !height) return null
    const align = look?.align ?? (found?.number ? 'right' : 'left')
    return (
      <div
        key={column}
        role="gridcell"
        aria-colindex={column + 1}
        title={found?.text || undefined}
        className={cn(
          'absolute truncate px-1.5 text-foreground select-text',
          look?.bold && 'font-semibold',
          look?.italic && 'italic',
          found?.number && 'tabular-nums',
          (rows > 1 || columns > 1) && 'z-1 bg-surface',
        )}
        style={{
          left: lefts[column]! - originLeft,
          top: tops[row]! - originTop,
          // A pixel short, so the lines between cells show.
          width: width - 1,
          height: height - 1,
          lineHeight: `${height - 1}px`,
          textAlign: align,
          ...(look?.fill ? { background: look.fill, color: darkTextOn(look.fill) ? 'black' : 'white' } : {}),
        }}
      >
        {found?.text}
      </div>
    )
  }
  const rows: ReactNode[] = []
  // A merged cell that starts above what is in view is drawn with the first row that shows part of it.
  const starts = new Set([...merges.map((merge) => merge.row)].filter((row) => row < firstRow))
  for (const row of [...starts, ...Array.from({ length: endRow - firstRow }, (_, index) => firstRow + index)]) {
    const filled = sheet.rows.get(row) ?? []
    const covering = merges.filter((merge) => row >= merge.row && row < merge.row + merge.rows)
    const drawn: ReactNode[] = []
    for (const merge of covering)
      if (merge.row === row)
        drawn.push(
          cell(
            row,
            merge.column,
            filled.find((entry) => entry.column === merge.column),
            merge.rows,
            merge.columns,
          ),
        )
    if (row >= firstRow)
      for (const entry of filled) {
        if (entry.column < firstColumn) continue
        if (entry.column >= endColumn) break
        const covered = covering.some(
          (merge) => entry.column >= merge.column && entry.column < merge.column + merge.columns,
        )
        if (!covered) drawn.push(cell(row, entry.column, entry))
      }
    if (drawn.length)
      rows.push(
        <div key={row} role="row" aria-rowindex={row + 1}>
          {drawn}
        </div>,
      )
  }
  const right = lefts[endColumn]! - originLeft
  const bottom = tops[endRow]! - originTop
  const between = (from: number, to: number) => Array.from({ length: to - from }, (_, index) => from + index + 1)
  return (
    <>
      <div aria-hidden="true">
        {between(firstRow, endRow).map((row) => (
          <div
            key={`r${row}`}
            className="absolute left-0 h-px bg-line"
            style={{ top: tops[row]! - originTop - 1, width: right }}
          />
        ))}
        {between(firstColumn, endColumn).map((column) => (
          <div
            key={`c${column}`}
            className="absolute top-0 w-px bg-line"
            style={{ left: lefts[column]! - originLeft - 1, height: bottom }}
          />
        ))}
      </div>
      {rows}
    </>
  )
})
