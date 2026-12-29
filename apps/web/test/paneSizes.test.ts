import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import {
  besideColumn,
  besideRoom,
  CHAT_MIN,
  DIVIDER,
  hasRoom,
  listCss,
  listRange,
  listWidth,
  PANEL_MIN,
  panelContent,
  panelWidth,
  SIDE_BY_SIDE_ROOM,
  sidebarWidth,
  sizeClass,
  SUMMARY_ROOM,
  SUMMARY_ROOM_CSS,
} from '../src/workspace/paneSizes'

const WIDTHS = [900, 1100, 1280, 1440, 1512, 1728, 1920, 2560, 3440]
const OPEN = [null, 'wide', 'compact'] as const

/** What a window of this width shows with Files or Changes open, as a fresh start lays it out. */
function layout(window: number, shown = true) {
  const sidebar = sidebarWidth(window, 'wide', null)
  const side = shown && sidebar.fits ? sidebar.width : 0
  const area = window - (side ? side + DIVIDER : 0)
  if (!hasRoom(undefined, area, besideRoom('wide'))) return 'covers'
  const room = area - DIVIDER
  const panel = Math.round(panelWidth(room, 'wide', null))
  const least = besideColumn({ kind: 'scm' })
  const files = panel >= least + listRange('files').min ? Math.min(listWidth('files', panel), panel - least) : 0
  return { side, chat: room - panel, panel, files, sideBySide: panel - files >= SIDE_BY_SIDE_ROOM }
}

it('gives every pane a size that suits the window', () => {
  expect(Object.fromEntries(WIDTHS.map((width) => [width, layout(width)]))).toMatchInlineSnapshot(`
    {
      "1100": {
        "chat": 423,
        "files": 0,
        "panel": 676,
        "side": 0,
        "sideBySide": false,
      },
      "1280": {
        "chat": 420,
        "files": 0,
        "panel": 618,
        "side": 240,
        "sideBySide": false,
      },
      "1440": {
        "chat": 438,
        "files": 0,
        "panel": 752,
        "side": 248,
        "sideBySide": false,
      },
      "1512": {
        "chat": 449,
        "files": 0,
        "panel": 805,
        "side": 256,
        "sideBySide": false,
      },
      "1728": {
        "chat": 478,
        "files": 228,
        "panel": 952,
        "side": 296,
        "sideBySide": false,
      },
      "1920": {
        "chat": 505,
        "files": 260,
        "panel": 1085,
        "side": 328,
        "sideBySide": false,
      },
      "2560": {
        "chat": 610,
        "files": 320,
        "panel": 1608,
        "side": 340,
        "sideBySide": true,
      },
      "3440": {
        "chat": 756,
        "files": 320,
        "panel": 2342,
        "side": 340,
        "sideBySide": true,
      },
      "900": "covers",
    }
  `)
})

it('leaves a short panel half of the work area, and one with files most of it, however wide the reading column', () => {
  for (let room = 1200; room < 3600; room += 50) {
    expect(panelWidth(room, 'compact', null)).toBeGreaterThanOrEqual(room / 2)
    expect(panelWidth(room, 'wide', null) / room).toBeGreaterThan(0.6)
  }
})

it('gives the chat no more than the reading column and the padding around it', () => {
  const column = Number(
    readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8').match(/--chat-column-width: (\d+)px/)![1],
  )
  expect(5000 - panelWidth(5000, 'compact', null)).toBe(column + 32)
})

it('adds up in every window, whatever was dragged', () => {
  for (const content of OPEN)
    for (const chosen of [null, 240, 400, 560])
      for (let window = 900; window < 3600; window += 7) {
        const sidebar = sidebarWidth(window, content, chosen)
        expect(sidebar.width).toBeGreaterThanOrEqual(240)
        if (!content || !sidebar.fits) continue
        for (const share of [null, 1, 55, 99]) {
          const room = window - sidebar.width - 2 * DIVIDER
          const panel = panelWidth(room, content, share)
          expect(room - panel).toBeGreaterThanOrEqual(CHAT_MIN)
          expect(panel).toBeGreaterThanOrEqual(PANEL_MIN)
        }
      }
})

it('narrows a dragged sidebar for a page or a chat without a panel, and never folds it for one', () => {
  expect(sidebarWidth(1400, null, 540)).toMatchObject({ width: 540, fits: true })
  expect(sidebarWidth(900, null, 540)).toMatchObject({ width: 336, fits: true })
  expect(sidebarWidth(750, null, 540)).toMatchObject({ width: 240, fits: true })
})

it('narrows a dragged sidebar before it folds it, and leaves it alone with no panel open', () => {
  expect(sidebarWidth(1400, null, 480)).toMatchObject({ width: 480, fits: true })
  expect(sidebarWidth(1400, 'wide', 480)).toMatchObject({ width: 416, fits: true })
  expect(sidebarWidth(1222, 'wide', 480)).toMatchObject({ width: 240, fits: true })
  // Folded, it opens over the work area at the width the person gave it.
  expect(sidebarWidth(1221, 'wide', 480)).toMatchObject({ width: 480, fits: false })
  expect(sidebarWidth(1240, 'wide', 480, false).fits).toBe(false)
  expect(sidebarWidth(1246, 'wide', 480, false).fits).toBe(true)
})

it('sizes the lists of a thread and of the pages from the room beside the sidebar', () => {
  const lists = (window: number) => {
    const page = window - sidebarWidth(window, null, null).width - DIVIDER
    return [listWidth('summary', page), listWidth('items', page), listWidth('sections', page)]
  }
  // The thread summary, the list beside an open pull request, and the sections of Customize.
  expect(Object.fromEntries(WIDTHS.map((width) => [width, lists(width)]))).toEqual({
    900: [290, 320, 200],
    1100: [290, 344, 200],
    1280: [290, 416, 208],
    1440: [290, 476, 238],
    1512: [301, 502, 251],
    1728: [343, 520, 260],
    1920: [350, 520, 260],
    2560: [350, 520, 260],
    3440: [350, 520, 260],
  })
})

it('stops a list growing where its rows have no more use for the width', () => {
  expect([500, 1000, 3000].map((room) => listWidth('files', room))).toEqual([220, 240, 320])
  expect(listCss('files')).toBe('clamp(220px, 24%, 320px)')
})

it('starts a terminal or a page narrower than files, and judges it from every open tab', () => {
  expect(panelContent([{ kind: 'terminal' }, { kind: 'browser' }])).toBe('compact')
  expect(panelContent([{ kind: 'terminal' }, { kind: 'scm' }])).toBe('wide')
  expect(panelWidth(1150, 'compact', null)).toBe(575)
  expect(panelWidth(1150, 'compact', null)).toBeLessThan(panelWidth(1150, 'wide', null))
})

it('does not flip back and forth around a limit', () => {
  let had = hasRoom(undefined, 1000, 981)
  const changes: number[] = []
  for (const width of [990, 981, 980, 985, 979, 990, 1004, 1005, 990, 981, 980]) {
    const next = hasRoom(had, width, 981)
    if (next !== had) changes.push(width)
    had = next
  }
  expect(changes).toEqual([980, 1005, 980])
  expect(sizeClass(2205, 'medium')).toBe('medium')
  expect(sizeClass(2224, 'medium')).toBe('large')
  expect(sizeClass(2205, 'large')).toBe('large')
  expect(sizeClass(2199, 'large')).toBe('medium')
  expect(sizeClass(1210, 'small')).toBe('small')
})

/** A CSS length in a pane this wide. */
const css = (length: string, pane: number) =>
  Function(
    'min',
    'max',
    'clamp',
    `return ${length.replaceAll('px', '').replace(/([\d.]+)%/g, `($1 * ${pane} / 100)`)}`,
  )(Math.min, Math.max, (least: number, value: number, most: number) =>
    Math.max(least, Math.min(most, value)),
  ) as number

/** Where the reading column stands beside the open summary, with the workspace panel closed. */
function beside(pane: number, had?: boolean) {
  const makesRoom = hasRoom(had, pane, SUMMARY_ROOM)
  const room = makesRoom ? css(SUMMARY_ROOM_CSS, pane) : 0
  const width = Math.min(800, pane - 72 - room)
  const left = (pane - room - width) / 2
  return { makesRoom, left, width, gap: pane - css(listCss('summary'), pane) - left - width }
}

it('moves the reading column only as far as the summary needs, then narrows it, then lets the card float', () => {
  // Clear of the card already: the column stays in the middle.
  for (const pane of [1548, 1700, 2400]) expect(beside(pane)).toMatchObject({ left: (pane - 800) / 2, width: 800 })
  // Moved, at its full width, exactly clear of the card.
  for (const pane of [1547, 1400, 1257, 1151]) {
    const at = beside(pane)
    expect(at.width).toBeCloseTo(800)
    expect(at.gap).toBeCloseTo(24)
    expect(at.left).toBeLessThan((pane - 800) / 2)
    expect(at.left).toBeGreaterThanOrEqual(36)
  }
  // At the near edge, and narrower.
  for (const pane of [1149, 1000, 910]) {
    const at = beside(pane)
    expect(at.left).toBeCloseTo(36)
    expect(at.gap).toBeCloseTo(24)
    expect(at.width).toBeLessThan(800)
    expect(at.width).toBeGreaterThanOrEqual(560)
  }
  // Too narrow: the card lies over a column that stays as it was.
  expect(beside(909)).toMatchObject({ makesRoom: false, left: 54.5, width: 800 })
})

it('never jumps as the pane is resized while the conversation makes room', () => {
  for (let pane = SUMMARY_ROOM; pane < 1700; pane++) {
    const [now, next] = [beside(pane), beside(pane + 1)]
    expect(Math.abs(next.left - now.left)).toBeLessThanOrEqual(1)
    expect(Math.abs(next.width - now.width)).toBeLessThanOrEqual(1)
    expect(now.gap).toBeGreaterThan(23.9)
  }
})

it('makes room again only once the pane is a little wider than where the card began to float', () => {
  expect([909, 910, 933, 934].map((pane) => beside(pane, false).makesRoom)).toEqual([false, false, false, true])
  expect([909, 910, 933, 934].map((pane) => beside(pane, true).makesRoom)).toEqual([false, true, true, true])
})

it('follows the sidebar: the same window makes room with it folded and lets the card float with it open', () => {
  expect(beside(1120).makesRoom).toBe(true)
  expect(beside(1120 - sidebarWidth(1120, null, null).width - DIVIDER).makesRoom).toBe(false)
})
