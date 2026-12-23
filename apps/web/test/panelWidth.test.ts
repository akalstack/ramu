import { beforeEach, expect, it, vi } from 'vitest'
import {
  automaticPanelWidth,
  besideColumn,
  besideRoom,
  CHAT_MIN,
  DIVIDER,
  FILE_COLUMN,
  hasRoom,
  PANEL_MIN,
  panelContent,
  panelWidth,
  readPanelShare,
  SIDE_BY_SIDE_ROOM,
  sizeClass,
  writePanelShare,
} from '../src/workspace/panelWidth'

const stored = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local' }))
const legacy = vi.hoisted(() => new Map<string, string>())
vi.mock('../src/hostStorage', () => ({
  clearOwnHostLayout() {},
  hostStorageFor: () => ({ getItem: (key: string) => legacy.get(key) ?? null }),
}))

beforeEach(() => {
  stored.clear()
  legacy.clear()
})

const SIDEBAR = 288
/** What a window of this width shows with Files or Changes open, as a fresh start lays it out. */
function layout(window: number, sidebar = true) {
  const area = window - (sidebar ? SIDEBAR + DIVIDER : 0)
  if (!hasRoom(undefined, area, besideRoom('wide'))) return 'covers'
  const room = area - DIVIDER
  const panel = Math.round(automaticPanelWidth(room, 'wide'))
  const least = besideColumn({ kind: 'scm' })
  const column = panel >= least + FILE_COLUMN.min
  const diff = column ? panel - Math.min(FILE_COLUMN.fallback, panel - least) : panel
  return { chat: room - panel, panel, column, sideBySide: diff >= SIDE_BY_SIDE_ROOM }
}

it('shares every desktop window between the chat and the panel', () => {
  expect(Object.fromEntries([900, 1100, 1280, 1440, 1512, 1728, 1920, 2560, 3440].map((w) => [w, layout(w)]))).toEqual({
    900: 'covers',
    1100: 'covers',
    1280: { chat: 420, panel: 570, column: false, sideBySide: false },
    1440: { chat: 432, panel: 718, column: false, sideBySide: false },
    1512: { chat: 444, panel: 778, column: false, sideBySide: false },
    1728: { chat: 480, panel: 958, column: true, sideBySide: false },
    1920: { chat: 512, panel: 1118, column: true, sideBySide: false },
    2560: { chat: 618, panel: 1652, column: true, sideBySide: true },
    3440: { chat: 752, panel: 2398, column: true, sideBySide: true },
  })
  // The room of the sidebar is enough for both.
  expect(layout(1100, false)).toMatchObject({ chat: 423, panel: 676 })
  expect(layout(900, false)).toBe('covers')
})

it('never takes the chat under its least width, whatever share was saved', () => {
  for (const content of ['wide', 'compact'] as const)
    for (let room = besideRoom(content) - DIVIDER; room < 3600; room += 7)
      for (const share of [null, 1, 55, 99]) {
        const panel = panelWidth(room, content, share)
        expect(room - panel).toBeGreaterThanOrEqual(CHAT_MIN)
        expect(panel).toBeGreaterThanOrEqual(PANEL_MIN)
      }
})

it('starts a terminal or a page narrower than files, and judges it from every open tab', () => {
  expect(panelContent([{ kind: 'terminal' }, { kind: 'browser' }])).toBe('compact')
  expect(panelContent([{ kind: 'terminal' }, { kind: 'scm' }])).toBe('wide')
  expect(automaticPanelWidth(1150, 'compact')).toBe(575)
  expect(automaticPanelWidth(1150, 'compact')).toBeLessThan(automaticPanelWidth(1150, 'wide'))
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
  expect(sizeClass(1905, 'medium')).toBe('medium')
  expect(sizeClass(1924, 'medium')).toBe('large')
  expect(sizeClass(1905, 'large')).toBe('large')
  expect(sizeClass(1899, 'large')).toBe('medium')
  expect(sizeClass(1010, 'small')).toBe('small')
})

it('keeps a dragged share for its own window size, and goes back to automatic there alone', () => {
  writePanelShare('w.editor', 'large', 80)
  expect(readPanelShare('w.editor', 'large', 'local')).toBe(80)
  expect(readPanelShare('w.editor', 'medium', 'local')).toBeNull()
  writePanelShare('w.editor', 'medium', 40)
  writePanelShare('w.editor', 'large', null)
  expect(readPanelShare('w.editor', 'large', 'local')).toBeNull()
  expect(readPanelShare('w.editor', 'medium', 'local')).toBe(40)
})

it('keeps a width saved before sizes were told apart until it is changed', () => {
  stored.set('ramu.layout.workspace-v2.w.editor', '62.5')
  legacy.set('ramu.layout.workspace-v2.old.editor', '30')
  expect(readPanelShare('w.editor', 'large', 'local')).toBe(62.5)
  expect(readPanelShare('w.editor', 'medium', 'local')).toBe(62.5)
  expect(readPanelShare('old.editor', 'medium', 'local')).toBe(30)
  writePanelShare('w.editor', 'medium', null)
  expect(readPanelShare('w.editor', 'medium', 'local')).toBeNull()
  expect(readPanelShare('w.editor', 'large', 'local')).toBe(62.5)
  // The former default was no choice of the person's.
  stored.set('ramu.layout.workspace-v2.reset.editor', '55')
  expect(readPanelShare('reset.editor', 'medium', 'local')).toBeNull()
})
