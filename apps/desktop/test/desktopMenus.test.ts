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

const window = {} as BrowserWindow
beforeEach(() => {
  vi.clearAllMocks()
  desktop.writeText.mockResolvedValue(undefined)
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
