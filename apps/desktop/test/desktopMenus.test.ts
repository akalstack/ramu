import type { BrowserWindow } from 'electron'
import { beforeEach, expect, it, vi } from 'vitest'

const desktop = vi.hoisted(() => ({
  items: [] as { label?: string; enabled?: boolean; visible?: boolean; click?: () => void }[],
  closed: (() => {}) as () => void,
  readText: vi.fn(),
  writeText: vi.fn(),
}))
vi.mock('electron', () => ({
  clipboard: { readText: desktop.readText, writeText: desktop.writeText },
  ClipboardItem: class {
    constructor(public data: Record<string, unknown>) {}
  },
  Menu: {
    buildFromTemplate: (items: typeof desktop.items) => {
      desktop.items = items
      return {
        popup: ({ callback }: { callback: () => void }) => {
          desktop.closed = callback
        },
      }
    },
  },
}))
import { terminalMenu } from '../src/main/terminalMenu'
import { editorMenu } from '../src/main/editorMenu'

const window = {} as BrowserWindow
beforeEach(() => {
  vi.clearAllMocks()
  desktop.writeText.mockResolvedValue(undefined)
})

it('offers review comments and copy in read-only editors without edit actions', async () => {
  const result = editorMenu(window, { selection: 'selected code', editable: false, comment: true }, { x: 10, y: 10 })
  expect(desktop.items.map((item) => item.label)).not.toContain('Paste')
  expect(desktop.items.map((item) => item.label)).not.toContain('Cut')
  desktop.items.find((item) => item.label === 'Add review comment')!.click!()
  expect(await result).toBe('comment')
})

it('waits for native clipboard cut before editing the Monaco buffer', async () => {
  let finish!: () => void
  desktop.writeText.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve
    }),
  )
  const result = editorMenu(window, { selection: 'selected code', editable: true, comment: false }, { x: 10, y: 10 })
  desktop.items.find((item) => item.label === 'Cut')!.click!()
  desktop.closed()
  expect(desktop.writeText).toHaveBeenCalledWith('selected code')
  finish()
  expect(await result).toBe('cut')
})

it('returns native editor paste after menu dismissal without truncating it', async () => {
  desktop.readText.mockResolvedValue('pasted code')
  const result = editorMenu(window, { selection: '', editable: true, comment: false }, { x: 10, y: 10 })
  desktop.items.find((item) => item.label === 'Paste')!.click!()
  desktop.closed()
  expect(await result).toEqual({ paste: 'pasted code' })
})

it('returns terminal paste after the native menu closes, without losing the async clipboard read', async () => {
  let finish!: (text: string) => void
  desktop.readText.mockReturnValue(
    new Promise<string>((resolve) => {
      finish = resolve
    }),
  )
  const result = terminalMenu(window, '', { x: 10, y: 10 })
  desktop.items.find((item) => item.label === 'Paste')!.click!()
  desktop.closed()
  finish('echo hello\n')
  expect(await result).toEqual({ paste: 'echo hello\n' })
})

it('copies the terminal selection rather than the hidden textarea, and dismisses without action', async () => {
  const result = terminalMenu(window, 'selected terminal output', { x: 10, y: 10 })
  desktop.items.find((item) => item.label === 'Copy')!.click!()
  desktop.closed()
  expect(await result).toBeNull()
  expect(desktop.writeText).toHaveBeenCalledWith('selected terminal output')
})

it('copies the command and output under the pointer, and offers it only when there is one', async () => {
  const result = terminalMenu(window, '', { x: 10, y: 10 }, '$ ls\na.txt')
  const item = desktop.items.find((entry) => entry.label === 'Copy command and output')!
  expect(item).toMatchObject({ visible: true })
  item.click!()
  desktop.closed()
  expect(await result).toBeNull()
  expect(desktop.writeText).toHaveBeenCalledWith('$ ls\na.txt')
  void terminalMenu(window, '', { x: 10, y: 10 })
  expect(desktop.items.find((entry) => entry.label === 'Copy command and output')).toMatchObject({ visible: false })
})
