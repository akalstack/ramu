// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const listed = vi.hoisted(() => ({
  entries: ['a.md', 'b.md', 'c.dmg'].map((name) => ({ name, path: `tmp/${name}`, kind: 'file' })),
  truncated: false,
}))
const openView = vi.hoisted(() => vi.fn())
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<object>()),
  useQueries: ({ queries }: { queries: unknown[] }) => queries.map(() => ({ data: listed, refetch: vi.fn() })),
}))
vi.mock('../src/ipc', () => ({
  invoke: vi.fn(() => Promise.resolve([])),
  invokeOn: vi.fn(),
  invokeUncachedOn: vi.fn(),
  copyText: vi.fn(() => Promise.resolve()),
  ramu: { on: () => () => {} },
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ workspaceOf: (id: string) => id, taskUi: {}, openView }),
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local', isLocal: true, invoke: vi.fn() }) }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/dataQueries', async () => ({
  queryClient: new (await import('@tanstack/react-query')).QueryClient(),
  ipcQueryKeyOn: (...key: unknown[]) => key,
}))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/composer/ComposerSuggestions', () => ({ FILE_DRAG_TYPE: 'application/x-ramu-file' }))
vi.mock('../src/lib/listDetail', () => ({ useListPicked: () => () => {} }))
import { HostFolderTree } from '../src/sidebar/explorer/HostFolderTree'
import { explorerClipboard } from '../src/sidebar/explorer/shared'

const row = (name: string) => document.querySelector<HTMLElement>(`[data-path="host-files:tmp/${name}"]`)!
const items = async () => (await screen.findAllByRole('menuitem')).map((item) => item.textContent)

beforeEach(() => {
  openView.mockClear()
  explorerClipboard.clip = null
  Element.prototype.scrollIntoView = () => {}
  render(createElement(HostFolderTree, { taskId: 't1', filePath: 'tmp/a.md', folder: null }))
})
afterEach(cleanup)

it('shows an installer’s menu with the keyboard’s menu key, with a way to its folder and nothing that changes it', async () => {
  fireEvent.keyDown(row('c.dmg'), { key: 'ContextMenu' })
  const shown = (await items()).join('|')
  expect(shown).toMatch(/Copy path/)
  expect(shown).toMatch(/Reveal|Show in folder/)
  expect(shown).not.toMatch(/Cut|Paste|Rename|Delete|Duplicate|relative/)
})

it('picks a run with ⇧ and copies it with the keyboard, without opening the files', () => {
  fireEvent.click(row('a.md'))
  openView.mockClear()
  fireEvent.click(row('c.dmg'), { shiftKey: true })
  expect(openView).not.toHaveBeenCalled()
  fireEvent.keyDown(row('c.dmg'), { key: 'c', metaKey: true })
  expect(explorerClipboard.clip).toMatchObject({
    repoId: 'host-files',
    cut: false,
    paths: ['tmp/a.md', 'tmp/b.md', 'tmp/c.dmg'],
  })
  explorerClipboard.clip = null
  for (const key of ['x', 'v']) fireEvent.keyDown(row('c.dmg'), { key, metaKey: true })
  fireEvent.keyDown(row('c.dmg'), { key: 'Delete' })
  expect(explorerClipboard.clip).toBeNull()
})
