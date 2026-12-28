import { describe, expect, it } from 'vitest'
import { outlineLine, renderOutline } from '@ramu/shared/screenOutline'
import { holdsFocus, parseAppTree, relocate, tellsEnough } from '../src/computer/appTree'
import { CANVAS, CHAT, fewFiles, FILES, INDONESIAN, SETTINGS, textEdit } from './fixtures/appTrees'

const lines = (tree: string) => parseAppTree(tree).nodes.map((node) => outlineLine(node))
const refOf = (tree: string, words: string) => parseAppTree(tree).nodes.find((node) => node.name === words)!.ref!

describe('an app window as an outline', () => {
  it('names each control with its state, and leaves out empty boxes and what only repeats', () => {
    expect(lines(SETTINGS)).toEqual([
      '[0] standard window "Network"',
      '  [1] split group "main, SidebarNavigationView"',
      '    [3] search text field "Search"',
      '    [4] scroll area',
      '      [5] list "Sidebar"',
      '        [6] row "Wi-Fi"',
      '        [7] row "Network" (selected)',
      '        [8] row "Sound"',
      '    [10] heading "Network"',
      '    [11] switch "Firewall" (on)',
      '    - Turning this off lets other computers on the network reach this one, which most people never want.',
      '    [13] pop up button "Location" = "Automatic" can: Pick',
      '    [14] button "Apply" (disabled)',
      '  [15] sheet',
      '    [16] text "Name and password"',
      '    [17] text field "Name" = "dina" (focused)',
      '    [18] secure text field "Password"',
      '    [19] button "Cancel"',
      '    [20] button "Join"',
      '  [21] button "close button"',
      '[22] menu bar',
      '  [23] Apple',
      '  [24] File',
      '  [25] Edit',
      '  [26] View',
      '  [27] Window',
      '  [28] Help',
    ])
  })

  it('never carries what a password field holds, nor what is selected beside one', () => {
    const tree = SETTINGS.replace(/The focused.*$/, 'Selected text: [hunter2-planted]')
    expect(JSON.stringify(parseAppTree(SETTINGS))).not.toContain('hunter2')
    expect(JSON.stringify(parseAppTree(tree))).not.toContain('hunter2')
    expect(parseAppTree(`${CANVAS}\n\nSelected text: [one\n\t99 button Pay\ntwo]`)).toMatchObject({
      selected: 'one\n\t99 button Pay\ntwo',
    })
    expect(lines(`${CANVAS}\n\nSelected text: [one\n\t99 button Pay\ntwo]`).join()).not.toContain('Pay')
  })

  it('reads a Mac in another language, where kinds and names are not told apart', () => {
    expect(lines(INDONESIAN)).toEqual([
      '[0] jendela standar Semua Catatan',
      '  [1] tombol "Hapus" (disabled)',
      '  [2] tombol "Catatan Baru"',
      '  [3] area teks "Isi" = "Belanja: beras, telur"',
    ])
  })

  it('shows the first of a long list, and the rest by its ref or by words', () => {
    const { nodes } = parseAppTree(FILES)
    const { outline, omitted } = renderOutline(nodes)
    expect(outline.length).toBeLessThanOrEqual(16_000)
    expect(outline).toMatch(/… 1\d\d more: read with section=5/)
    expect(omitted).toBeUndefined()
    // A chat that fits is shown to its newest message.
    const chat = renderOutline(parseAppTree(CHAT).nodes, { whole: true })
    expect(chat.outline).toContain('Message number 60')
    expect(chat.outline.length).toBeLessThanOrEqual(16_000)
    expect(renderOutline(nodes, { find: 'Report 187.pdf' }).outline).toContain('Report 187.pdf')
  })

  it('knows when an app tells too little to work without a picture', () => {
    expect(tellsEnough(parseAppTree(CANVAS).nodes)).toBe(false)
    expect(tellsEnough(parseAppTree(SETTINGS).nodes)).toBe(true)
    expect(tellsEnough(parseAppTree(CHAT).nodes)).toBe(true)
    expect(parseAppTree('App=x (pid 1)\nWindow: "x", App: x.').nodes).toEqual([])
  })
})

describe('a text document', () => {
  it('shows its words and how far it is scrolled, without the parts of the scroll bar', () => {
    expect(lines(textEdit('Line 1\\nLine 2', '0.314'))).toEqual([
      '[0] standard window "Untitled"',
      '  [1] scroll area',
      '    [2] text entry area = "First Text View Line 1\\\\nLine 2"',
      '    scroll bar = "0.31"',
      '    [8] ruler',
      '  [9] button "close button"',
    ])
  })

  it('stays the same control while it is typed in and scrolled', () => {
    const before = parseAppTree(textEdit('Line 1')).nodes
    const after = parseAppTree(textEdit('Line 1 and more', '0.5')).nodes
    expect(relocate(before, 2, after)).toBe(2)
    expect(relocate(before, 1, after)).toBe(1)
  })
})

describe('a ref after the app was numbered anew', () => {
  const seen = parseAppTree(fewFiles(['a.pdf', 'b.pdf', 'c.pdf'])).nodes
  const row = 11 // the row of b.pdf, which has no words of its own

  it('finds the same row when others came before it, not the one that now has its number', () => {
    const now = parseAppTree(fewFiles(['new.pdf', 'a.pdf', 'b.pdf', 'c.pdf'])).nodes
    expect(relocate(seen, row, seen)).toBe(row)
    expect(relocate(seen, row, now)).toBe(row + 5)
  })

  it('gives nothing when it is gone, or cannot be told from another', () => {
    expect(relocate(seen, row, parseAppTree(fewFiles(['a.pdf', 'c.pdf'])).nodes)).toBeNull()
    expect(relocate(seen, row, parseAppTree(fewFiles(['b.pdf', 'a.pdf', 'b.pdf'])).nodes)).toBeNull()
    expect(relocate(seen, 999, seen.slice())).toBeNull()
  })

  it('knows whether a field took the focus', () => {
    const { nodes } = parseAppTree(SETTINGS)
    expect(holdsFocus(nodes, 17)).toBe(true)
    expect(holdsFocus(nodes, 15)).toBe(true)
    expect(holdsFocus(nodes, 18)).toBe(false)
    expect(refOf(SETTINGS, 'Join')).toBe(20)
  })
})
