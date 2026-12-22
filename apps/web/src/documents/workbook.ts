import { format, getFormatFromId } from 'numfmt'
import { Parser } from 'saxen'
import { OfficeError, openArchive, type ArchiveLimits } from './officeArchive'

export interface SheetCell {
  column: number
  text: string
  /** Numbers and dates sit at the end of their cell, as in Excel. */
  number?: true
  /** An index into the workbook's `looks`. */
  look?: number
}

/** How a cell is drawn, where it differs from plain text. */
export interface CellLook {
  bold?: true
  italic?: true
  align?: 'left' | 'center' | 'right'
  /** `#rrggbb`. */
  fill?: string
}

export interface Merge {
  row: number
  column: number
  rows: number
  columns: number
}

export interface Sheet {
  name: string
  /** Cells by row, both counted from 0 and in order; a row with nothing in it is absent. */
  rows: Map<number, SheetCell[]>
  rowCount: number
  columnCount: number
  /** Widths and heights in pixels, where the file sets them; 0 is hidden. */
  widths: Map<number, number>
  heights: Map<number, number>
  merges: Merge[]
  /** How many rows and columns stay in place while the rest scrolls. */
  frozenRows: number
  frozenColumns: number
  /** The sheet holds more than is shown. */
  cut: boolean
}

export interface Workbook {
  sheets: Sheet[]
  looks: CellLook[]
}

const LIMITS: ArchiveLimits = { entries: 5_000, part: 200 * 1024 * 1024, total: 320 * 1024 * 1024 }
/** Cells kept across a workbook; the rest of a longer one is left out, and the sheet says so. */
export const MAX_CELLS = 1_000_000
const MAX_ROWS = 1_048_576
const MAX_COLUMNS = 16_384
const MAX_MERGES = 5_000
const MAX_SHEETS = 500
/** The longest text drawn in one cell. */
const MAX_TEXT = 2_000
/** Characters to pixels as Excel does for its default face, with the padding it adds. */
const widthOf = (characters: number) => Math.round(Math.min(255, Math.max(0, characters)) * 7 + 5)

type Attributes = Record<string, string>

/** Walks a part's elements by their name without a prefix, which Excel leaves out and other writers may not. */
function walk(
  part: Uint8Array | undefined,
  on: {
    open?(name: string, attributes: () => Attributes): void
    close?(name: string): void
    text?(text: string): void
  },
) {
  if (!part) return
  const local = (name: string) => name.slice(name.indexOf(':') + 1)
  const parser = new Parser()
  parser.on('error', () => {
    throw new OfficeError('broken')
  })
  parser.on('openTag', (name: string, attributes: () => Attributes, decode: (text: string) => string) => {
    on.open?.(local(name), () => {
      const found: Attributes = Object.create(null)
      for (const [key, value] of Object.entries(attributes())) found[key] = decode(value)
      return found
    })
  })
  parser.on('closeTag', (name: string) => on.close?.(local(name)))
  if (on.text) {
    const text = on.text
    parser.on('text', (value: string, decode: (text: string) => string) => text(decode(value)))
    parser.on('cdata', (value: string) => text(value))
  }
  const failed: unknown = parser.parse(new TextDecoder().decode(part))
  if (failed instanceof Error) throw new OfficeError('broken')
}

/** `BC12` as a row and column counted from 0, or null when it is not a cell's name. */
export function cellAt(name: string): { row: number; column: number } | null {
  const match = /^\$?([A-Z]{1,3})\$?(\d{1,7})$/.exec(name)
  if (!match) return null
  let column = 0
  for (const letter of match[1]!) column = column * 26 + letter.charCodeAt(0) - 64
  const row = Number(match[2])
  return row < 1 || row > MAX_ROWS || column > MAX_COLUMNS ? null : { row: row - 1, column: column - 1 }
}

/** The letters over a column counted from 0. */
export function columnName(column: number): string {
  let name = ''
  for (let rest = column + 1; rest > 0; rest = Math.floor((rest - 1) / 26))
    name = String.fromCharCode(65 + ((rest - 1) % 26)) + name
  return name
}

/** Where a relationship points, from the part's folder; an address outside the file is never followed. */
function relationships(parts: Record<string, Uint8Array>, path: string, folder: string) {
  const found = new Map<string, { type: string; path: string }>()
  walk(parts[path], {
    open(name, attributes) {
      if (name !== 'Relationship') return
      const { Id, Type = '', Target = '', TargetMode } = attributes()
      if (!Id || TargetMode === 'External') return
      const steps = Target.startsWith('/') ? [] : folder.split('/').filter(Boolean)
      for (const step of Target.split('/')) {
        if (step === '..') steps.pop()
        else if (step && step !== '.') steps.push(step)
      }
      found.set(Id, { type: Type.slice(Type.lastIndexOf('/') + 1), path: steps.join('/') })
    },
  })
  return found
}

function sharedStrings(part: Uint8Array | undefined) {
  const strings: string[] = []
  let text = ''
  let reading = false
  // The reading aid beside Japanese text (`rPh`) is not part of the text.
  let aside = false
  walk(part, {
    open(name) {
      if (name === 'si') text = ''
      else if (name === 'rPh') aside = true
      else if (name === 't') reading = !aside
    },
    close(name) {
      if (name === 'si') strings.push(text.slice(0, MAX_TEXT))
      else if (name === 'rPh') aside = false
      else if (name === 't') reading = false
    },
    text(value) {
      if (reading && text.length < MAX_TEXT) text += value
    },
  })
  return strings
}

/** The theme's colours in the order styles count them: light and dark swap places in each of the first two pairs. */
function themeColors(part: Uint8Array | undefined) {
  const colors: string[] = []
  let inside = false
  walk(part, {
    open(name, attributes) {
      if (name === 'clrScheme') inside = true
      else if (inside && name === 'srgbClr') colors.push(attributes().val ?? '')
      else if (inside && name === 'sysClr') colors.push(attributes().lastClr ?? '')
    },
    close(name) {
      if (name === 'clrScheme') inside = false
    },
  })
  const [dark1, light1, dark2, light2, ...accents] = colors
  return [light1, dark1, light2, dark2, ...accents]
}

/** `#rrggbb` for a style's colour, lightened or darkened by its tint, or undefined for one Ramu does not know. */
function colorOf({ rgb, theme, tint }: Attributes, themes: (string | undefined)[]): string | undefined {
  const hex = rgb ? rgb.slice(-6) : theme ? themes[Number(theme)] : undefined
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined
  const by = Math.max(-1, Math.min(1, Number(tint) || 0))
  const channels = [0, 2, 4].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16)
    return Math.round(by < 0 ? value * (1 + by) : value + (255 - value) * by)
  })
  return `#${channels.map((value) => value.toString(16).padStart(2, '0')).join('')}`
}

/** Each cell style's number format and look. */
function cellStyles(part: Uint8Array | undefined, themes: (string | undefined)[]) {
  const formats = new Map<number, string>()
  const fonts: { bold?: true; italic?: true }[] = []
  const fills: (string | undefined)[] = []
  const styles: { format: string; look: CellLook }[] = []
  let list = ''
  walk(part, {
    open(name, attributes) {
      if (['fonts', 'fills', 'cellXfs', 'dxfs', 'cellStyleXfs'].includes(name)) list = name
      else if (name === 'numFmt' && list !== 'dxfs') {
        const { numFmtId, formatCode } = attributes()
        if (formatCode) formats.set(Number(numFmtId), formatCode.slice(0, 255))
      } else if (list === 'fonts') {
        const font = fonts.at(-1)
        if (name === 'font') fonts.push({})
        else if (font && name === 'b' && attributes().val !== '0') font.bold = true
        else if (font && name === 'i' && attributes().val !== '0') font.italic = true
      } else if (list === 'fills') {
        if (name === 'fill') fills.push(undefined)
        else if (name === 'fgColor') fills[fills.length - 1] = colorOf(attributes(), themes)
      } else if (list === 'cellXfs') {
        if (name === 'xf') {
          const { numFmtId, fontId, fillId } = attributes()
          const id = Number(numFmtId) || 0
          const fill = fills[Number(fillId)]
          styles.push({
            // Only the first 50 are Excel's own; any other number must be one the file spells out.
            format: formats.get(id) ?? (id < 50 ? getFormatFromId(id) : null) ?? 'General',
            look: { ...fonts[Number(fontId)], ...(fill ? { fill } : {}) },
          })
        } else if (name === 'alignment') {
          const { horizontal } = attributes()
          const style = styles.at(-1)
          if (style && (horizontal === 'left' || horizontal === 'center' || horizontal === 'right'))
            style.look.align = horizontal
        }
      }
    },
    close(name) {
      if (name === list) list = ''
    },
  })
  return styles
}

/** Reads the workbook in an `.xlsx` or `.xlsm` file: what its cells show, without running its formulas or macros or following its links. */
export function readWorkbook(bytes: Uint8Array): Workbook {
  const parts = openArchive(
    bytes,
    (name) =>
      /\.rels$/i.test(name) || /^xl\/(workbook|sharedStrings|styles|theme\/[^/]+|worksheets\/[^/]+)\.xml$/i.test(name),
    LIMITS,
  )
  const root = [...relationships(parts, '_rels/.rels', '').values()].find((entry) => entry.type === 'officeDocument')
  const path = root?.path ?? 'xl/workbook.xml'
  if (!parts[path]) throw new OfficeError('broken')
  const folder = path.slice(0, path.lastIndexOf('/') + 1)
  const links = relationships(parts, `${folder}_rels/${path.slice(folder.length)}.rels`, folder)
  const partOf = (type: string) => parts[[...links.values()].find((entry) => entry.type === type)?.path ?? '']

  const listed: { name: string; path: string }[] = []
  let from1904 = false
  walk(parts[path], {
    open(name, attributes) {
      if (name === 'workbookPr') from1904 = ['1', 'true'].includes(attributes().date1904 ?? '')
      if (name !== 'sheet') return
      const found = attributes()
      const id = Object.entries(found).find(([key]) => key.endsWith(':id'))?.[1]
      const link = links.get(id ?? '')
      if (link?.type === 'worksheet' && (found.state ?? 'visible') === 'visible' && listed.length < MAX_SHEETS)
        listed.push({ name: found.name ?? '', path: link.path })
    },
  })
  const strings = sharedStrings(partOf('sharedStrings'))
  const styles = cellStyles(partOf('styles'), themeColors(partOf('theme')))
  const room = { cells: MAX_CELLS }
  return {
    sheets: listed.map((entry) => readSheet(entry.name, parts[entry.path], { strings, styles, from1904, room })),
    looks: styles.map((style) => style.look),
  }
}

function readSheet(
  name: string,
  part: Uint8Array | undefined,
  book: {
    strings: string[]
    styles: { format: string; look: CellLook }[]
    from1904: boolean
    /** Cells still to be given out, shared by every sheet. */
    room: { cells: number }
  },
): Sheet {
  const sheet: Sheet = {
    name,
    rows: new Map(),
    rowCount: 0,
    columnCount: 0,
    widths: new Map(),
    heights: new Map(),
    merges: [],
    frozenRows: 0,
    frozenColumns: 0,
    cut: false,
  }
  let row = -1
  let column = -1
  let cells: SheetCell[] = []
  let type = ''
  let style = 0
  let value = ''
  let formula = ''
  let reading: '' | 'value' | 'formula' = ''
  let aside = false
  walk(part, {
    open(tag, attributes) {
      if (tag === 'v' || tag === 't') reading = aside ? '' : 'value'
      else if (tag === 'f') reading = 'formula'
      else if (tag === 'rPh') aside = true
      else if (tag === 'c') {
        const found = attributes()
        const at = found.r ? cellAt(found.r) : null
        column = at ? at.column : column + 1
        type = found.t ?? 'n'
        style = Number(found.s) || 0
        value = ''
        formula = ''
      } else if (tag === 'row') {
        const { r, ht, hidden } = attributes()
        row = r ? Number(r) - 1 : row + 1
        column = -1
        cells = []
        if (row >= 0 && row < MAX_ROWS) {
          if (hidden === '1' || hidden === 'true') sheet.heights.set(row, 0)
          else if (Number(ht) > 0) sheet.heights.set(row, Math.round((Math.min(409, Number(ht)) * 4) / 3))
        }
      } else if (tag === 'col') {
        const { min, max, width, hidden } = attributes()
        const pixels = hidden === '1' || hidden === 'true' ? 0 : width ? widthOf(Number(width)) : null
        if (pixels !== null)
          for (let at = Math.max(1, Number(min)); at <= Math.min(MAX_COLUMNS, Number(max)); at += 1)
            sheet.widths.set(at - 1, pixels)
      } else if (tag === 'pane') {
        const { state, xSplit, ySplit } = attributes()
        if (state !== 'frozen' && state !== 'frozenSplit') return
        sheet.frozenRows = Math.max(0, Math.floor(Number(ySplit) || 0))
        sheet.frozenColumns = Math.max(0, Math.floor(Number(xSplit) || 0))
      } else if (tag === 'mergeCell' && sheet.merges.length < MAX_MERGES) {
        const [from, to] = (attributes().ref ?? '').split(':').map(cellAt)
        if (from && to && to.row >= from.row && to.column >= from.column)
          sheet.merges.push({ ...from, rows: to.row - from.row + 1, columns: to.column - from.column + 1 })
      }
    },
    text(text) {
      if (reading === 'value') value += text
      else if (reading) formula += text
    },
    close(tag) {
      if (tag === 'v' || tag === 't' || tag === 'f') reading = ''
      else if (tag === 'rPh') aside = false
      else if (tag === 'c') {
        if (row < 0 || row >= MAX_ROWS || column >= MAX_COLUMNS) return
        const drawn = book.styles[style]
        // A file written by a program may hold a formula Excel has not worked out yet; the formula says more than a blank.
        const shown: { text: string; number?: true } =
          !value && formula
            ? { text: `=${formula}`.slice(0, MAX_TEXT) }
            : cellText(type, value, drawn?.format ?? 'General', book)
        if (!shown.text && !drawn?.look.fill) return
        if (book.room.cells <= 0) {
          sheet.cut = true
          return
        }
        book.room.cells -= 1
        cells.push({
          column,
          text: shown.text,
          ...(shown.number ? { number: true as const } : {}),
          ...(drawn && Object.keys(drawn.look).length ? { look: style } : {}),
        })
        sheet.columnCount = Math.max(sheet.columnCount, column + 1)
      } else if (tag === 'row' && cells.length) {
        sheet.rows.set(
          row,
          cells.sort((a, b) => a.column - b.column),
        )
        sheet.rowCount = Math.max(sheet.rowCount, row + 1)
      }
    },
  })
  return sheet
}

/** What a cell shows: its text, or its number the way its format writes it. */
function cellText(
  type: string,
  value: string,
  pattern: string,
  book: { strings: string[]; from1904: boolean },
): { text: string; number?: true } {
  if (type === 's') return { text: book.strings[Number(value)] ?? '' }
  if (type === 'b') return { text: value === '1' ? 'TRUE' : 'FALSE' }
  if (type !== 'n' || !value.trim()) return { text: value.slice(0, MAX_TEXT) }
  const number = Number(value)
  if (!Number.isFinite(number)) return { text: value.slice(0, MAX_TEXT) }
  // Files from old Macs count days from 1904, 1462 days after the usual start.
  const days = book.from1904 && /[dmyhs]/i.test(pattern.replace(/"[^"]*"|\\./g, '')) ? number + 1462 : number
  try {
    return { text: format(pattern, days, { throws: false }).trim().slice(0, MAX_TEXT), number: true }
  } catch {
    return { text: String(number), number: true }
  }
}

/** A comma, semicolon or tab separated file as a workbook of one sheet. */
export function readDelimited(bytes: Uint8Array): Workbook {
  const text = new TextDecoder().decode(bytes)
  if (text.slice(0, 8192).includes('\0')) throw new OfficeError('broken')
  const head = text.slice(0, text.indexOf('\n') < 0 ? undefined : text.indexOf('\n')).replace(/"[^"]*"/g, '')
  const [delimiter] = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)
  const rows = new Map<number, SheetCell[]>()
  const widths = new Map<number, number>()
  let cells: SheetCell[] = []
  let row = 0
  let column = 0
  let kept = 0
  let rowCount = 0
  let columnCount = 0
  let cut = false
  let at = 0
  const endCell = (value: string) => {
    if (value && column < MAX_COLUMNS) {
      const number = value.length < 30 && /^\s*-?[\d.,]*\d%?\s*$/.test(value)
      cells.push({ column, text: value.slice(0, MAX_TEXT), ...(number ? { number: true as const } : {}) })
      kept += 1
      columnCount = Math.max(columnCount, column + 1)
      // A file with no widths of its own gets them from its first rows.
      if (row < 200)
        widths.set(column, Math.max(widths.get(column) ?? 64, Math.min(360, widthOf(Math.min(value.length, 60)) + 12)))
    }
    column += 1
  }
  const endRow = () => {
    if (cells.length) {
      rows.set(row, cells)
      rowCount = row + 1
    }
    cells = []
    column = 0
    row += 1
  }
  while (at < text.length) {
    if (kept >= MAX_CELLS || row >= MAX_ROWS) {
      cut = true
      break
    }
    let value = ''
    if (text[at] === '"') {
      // A doubled quote inside quotes is one quote.
      for (at += 1; at < text.length;) {
        const quote = text.indexOf('"', at)
        value += text.slice(at, quote < 0 ? undefined : quote)
        at = quote < 0 ? text.length : quote + 1
        if (text[at] !== '"') break
        value += '"'
        at += 1
      }
    }
    let end = at
    while (end < text.length && text[end] !== delimiter && text[end] !== '\n') end += 1
    value += text.slice(at, text[end] === '\n' && text[end - 1] === '\r' ? end - 1 : end)
    endCell(value)
    if (text[end] !== delimiter || end + 1 >= text.length) endRow()
    at = end + 1
  }
  if (cells.length) endRow()
  return {
    sheets: [
      {
        name: '',
        rows,
        rowCount,
        columnCount,
        widths,
        heights: new Map(),
        merges: [],
        frozenRows: 0,
        frozenColumns: 0,
        cut,
      },
    ],
    looks: [],
  }
}
