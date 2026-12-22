// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { OfficeError, openArchive, safeWordFile } from '../src/documents/officeArchive'
import { cellAt, columnName, readDelimited, readWorkbook } from '../src/documents/workbook'
import { wordLink, wordPages } from '../src/documents/wordPages'

const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])))
const problemOf = (run: () => unknown) => {
  try {
    run()
  } catch (error) {
    return error instanceof OfficeError ? error.problem : error
  }
  return null
}
const OFFICE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const rels = (entries: [id: string, type: string, target: string, mode?: string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries
    .map(
      ([id, type, target, mode]) =>
        `<Relationship Id="${id}" Type="${OFFICE}/${type}" Target="${target}"${mode ? ` TargetMode="${mode}"` : ''}/>`,
    )
    .join('')}</Relationships>`

const workbook = (sheet: string, more: Record<string, string> = {}) =>
  zip({
    '_rels/.rels': rels([['r', 'officeDocument', 'xl/workbook.xml']]),
    'xl/workbook.xml': `<workbook xmlns:r="${OFFICE}"><sheets><sheet name="First &amp; last" r:id="a"/><sheet name="Hidden" state="hidden" r:id="a"/><sheet name="Second" r:id="b"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': rels([
      ['a', 'worksheet', 'worksheets/sheet1.xml'],
      ['b', 'worksheet', '/xl/worksheets/sheet2.xml'],
      ['s', 'sharedStrings', 'sharedStrings.xml'],
      ['t', 'styles', 'styles.xml'],
    ]),
    'xl/worksheets/sheet1.xml': `<worksheet>${sheet}</worksheet>`,
    'xl/worksheets/sheet2.xml': '<worksheet><sheetData/></worksheet>',
    'xl/sharedStrings.xml':
      '<sst><si><t>Plain</t></si><si><r><t>Rich </t></r><r><t>text</t></r><rPh><t>aside</t></rPh></si></sst>',
    'xl/styles.xml':
      '<styleSheet><numFmts><numFmt numFmtId="164" formatCode="&quot;Rp&quot; #,##0"/></numFmts><fonts><font/><font><b/></font></fonts><fills><fill/><fill><patternFill><fgColor rgb="FFFFEE00"/></patternFill></fill></fills><cellXfs><xf/><xf numFmtId="164" fontId="1" fillId="1"/><xf numFmtId="14"/></cellXfs></styleSheet>',
    ...more,
  })

describe('archive limits', () => {
  const limits = { entries: 3, part: 100, total: 150 }
  it('unpacks only what is asked for', () => {
    const parts = openArchive(zip({ 'a.xml': 'yes', 'vbaProject.bin': 'no' }), (name) => name.endsWith('.xml'), limits)
    expect(Object.keys(parts)).toEqual(['a.xml'])
  })
  it('refuses a part, a total or a number of entries past its limit', () => {
    const all = () => true
    expect(problemOf(() => openArchive(zip({ a: ' '.repeat(101) }), all, limits))).toBe('large')
    expect(problemOf(() => openArchive(zip({ a: ' '.repeat(90), b: ' '.repeat(90) }), all, limits))).toBe('large')
    expect(problemOf(() => openArchive(zip({ a: '', b: '', c: '', d: '' }), all, limits))).toBe('large')
  })
  it('never unpacks past the size an archive declares, so a false one gains nothing', () => {
    const bytes = zip({ a: 'x'.repeat(5000) })
    // The unpacked size in the archive's directory, set to 10.
    const directory = bytes.findIndex((_, at) => bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 1)
    new DataView(bytes.buffer, bytes.byteOffset).setUint32(directory + 24, 10, true)
    expect(openArchive(bytes, () => true, limits).a!.length).toBeLessThanOrEqual(10)
  })
  it('tells a damaged file from one locked with a password', () => {
    expect(problemOf(() => readWorkbook(strToU8('not a zip')))).toBe('broken')
    expect(problemOf(() => readWorkbook(zip({ 'other.txt': 'x' })))).toBe('broken')
    expect(problemOf(() => readWorkbook(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])))).toBe('locked')
  })
})

describe('workbooks', () => {
  it('reads cells as Excel shows them', () => {
    const { sheets, looks } = readWorkbook(
      workbook(
        `<sheetViews><sheetView><pane xSplit="1" ySplit="2" state="frozen"/></sheetView></sheetViews>
         <cols><col min="2" max="3" width="20"/><col min="4" max="4" hidden="1"/></cols>
         <sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
         <row r="3" ht="30"><c r="A3" s="1"><v>1234.5</v></c><c r="B3" s="2"><v>46023</v></c><c r="C3" t="b"><v>1</v></c><c r="D3" t="inlineStr"><is><t>In place</t></is></c><c r="E3"><f>SUM(A1:A2)</f></c><c r="F3" t="e"><v>#DIV/0!</v></c></row></sheetData>
         <mergeCells><mergeCell ref="A5:B6"/></mergeCells>`,
      ),
    )
    expect(sheets.map((sheet) => sheet.name)).toEqual(['First & last', 'Second'])
    const [sheet] = sheets
    expect(sheet!.rows.get(0)!.map((cell) => [cell.column, cell.text])).toEqual([
      [0, 'Plain'],
      [2, 'Rich text'],
    ])
    expect(sheet!.rows.get(2)!.map((cell) => cell.text)).toEqual([
      'Rp 1,235',
      '1/1/2026',
      'TRUE',
      'In place',
      '=SUM(A1:A2)',
      '#DIV/0!',
    ])
    expect(looks[sheet!.rows.get(2)![0]!.look!]).toEqual({ bold: true, fill: '#ffee00' })
    expect(sheet).toMatchObject({ rowCount: 3, columnCount: 6, frozenRows: 2, frozenColumns: 1, cut: false })
    expect(sheet!.widths.get(3)).toBe(0)
    expect(sheet!.widths.get(1)).toBe(145)
    expect(sheet!.heights.get(2)).toBe(40)
    expect(sheet!.merges).toEqual([{ row: 4, column: 0, rows: 2, columns: 2 }])
  })
  it('ignores cells placed outside a sheet and refuses a sheet cut off halfway', () => {
    const { sheets } = readWorkbook(
      workbook('<sheetData><row r="99999999"><c r="A99999999"><v>1</v></c></row></sheetData>'),
    )
    expect(sheets[0]!.rowCount).toBe(0)
    expect(problemOf(() => readWorkbook(workbook('<sheetData><row r="1"><c r="A1"')))).toBe('broken')
  })
  it('names cells both ways', () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA'])
    expect(cellAt('AA10')).toEqual({ row: 9, column: 26 })
    expect(cellAt('XFE1')).toBeNull()
  })
})

describe('delimited files', () => {
  const rowsOf = (text: string) =>
    [...readDelimited(strToU8(text)).sheets[0]!.rows.values()].map((row) => row.map((cell) => cell.text))
  it('reads quotes, line breaks inside them and the delimiter in use', () => {
    expect(rowsOf('a,"b, c"\r\n"d ""e""","f\ng"\n')).toEqual([
      ['a', 'b, c'],
      ['d "e"', 'f\ng'],
    ])
    expect(rowsOf('a;b\n1,5;2')).toEqual([
      ['a', 'b'],
      ['1,5', '2'],
    ])
    expect(rowsOf('a\tb')).toEqual([['a', 'b']])
  })
  it('keeps empty cells and rows in place', () => {
    const [sheet] = readDelimited(strToU8('a,,c\n\nd')).sheets
    expect(sheet!.rows.get(0)!.map((cell) => cell.column)).toEqual([0, 2])
    expect(sheet!.rows.get(2)![0]!.text).toBe('d')
    expect(sheet!.rowCount).toBe(3)
  })
})

describe('Word files', () => {
  const WORD = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
  const word = (body: string, more: Record<string, string> = {}) =>
    zip({
      '[Content_Types].xml': '<Types/>',
      '_rels/.rels': rels([['r', 'officeDocument', 'word/document.xml']]),
      'word/document.xml': `<w:document xmlns:w="${WORD}" xmlns:r="${OFFICE}"><w:body>${body}</w:body></w:document>`,
      'word/_rels/document.xml.rels': rels([
        ['x', 'hyperlink', 'javascript:alert(1)', 'External'],
        ['p', 'image', 'https://example.com/seen.png', 'External'],
      ]),
      ...more,
    })
  it('leaves macros and embedded files out', () => {
    const parts = openArchive(
      safeWordFile(word('', { 'word/vbaProject.bin': 'x', 'word/embeddings/a.bin': 'x', 'word/media/a.png': 'x' })),
      () => true,
      { entries: 99, part: 1e6, total: 1e6 },
    )
    expect(Object.keys(parts)).toContain('word/media/a.png')
    expect(Object.keys(parts).filter((name) => name.endsWith('.bin'))).toEqual([])
  })
  it('draws text and tables', async () => {
    const nodes = await wordPages(
      safeWordFile(
        word(
          '<w:p><w:r><w:t>Hello &lt;b&gt;</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
        ),
      ),
    )
    const page = document.createElement('div')
    page.append(...nodes)
    expect(page.querySelector('section p')!.textContent).toBe('Hello <b>')
    expect(page.querySelector('td')!.textContent).toBe('Cell')
  })
  it('follows only web and mail links and places in the file', () => {
    expect(wordLink('https://example.com')).toEqual({ url: 'https://example.com' })
    expect(wordLink('#part')).toEqual({ place: 'part' })
    for (const href of ['javascript:alert(1)', 'file:///etc/passwd', '', null]) expect(wordLink(href)).toBeNull()
  })
})
