import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { RepositoryBinding } from '@ramu/shared/types'
import type { ScratchpadListing } from '@ramu/shared/workspace/scratchpad'
import { ScratchpadSection } from '../src/sidebar/explorer/ScratchpadTree'

vi.mock('../src/ipc', () => ({ ramu: {}, invoke: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/i18n', async () => {
  const { translate } = await import('@ramu/shared/i18n')
  return {
    useLanguage() {},
    t: (text: string, values?: import('@ramu/shared/i18n').TranslationValues) => translate('en', text, values),
  }
})
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ({ openView: vi.fn() }) }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, status: 'connected', invoke: vi.fn() }),
}))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ canWrite: () => true, viewOnly: false }),
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/Menu', () => ({
  Menu: () => null,
  Dialog: () => null,
  Dropdown: () => null,
  timeAgo: () => '5m',
  useContextMenu: () => ({ menu: null, onContextMenu: vi.fn(), onKeyDown: vi.fn() }),
}))

const MB = 1024 * 1024
const listing = (over: Partial<ScratchpadListing> = {}): ScratchpadListing => ({
  path: '/home/me/.ramu/scratch/t1',
  exists: true,
  files: [
    { path: 'merge.mjs', bytes: 2048, modifiedAt: 2 },
    { path: 'logs/run.log', bytes: 3 * MB, modifiedAt: 1 },
  ],
  count: 2,
  bytes: 3 * MB + 2048,
  capBytes: 500 * MB,
  full: false,
  ...over,
})
const render = (value: ScratchpadListing, open = true) =>
  renderToStaticMarkup(
    createElement(ScratchpadSection, {
      taskId: 't1',
      bindings: [] as RepositoryBinding[],
      listing: value,
      open,
      setOpen: () => {},
      refresh: () => {},
    }),
  )

it('names the scratchpad with its file count and use, and lists each file with its size', () => {
  const closed = render(listing(), false)
  expect(closed).toContain('Scratchpad')
  expect(closed).toContain('aria-label="2 files"')
  expect(closed).toMatch(/3 MB of 500 MB/)
  expect(closed).not.toContain('merge.mjs')
  const open = render(listing())
  expect(open).toContain('merge.mjs')
  expect(open).toContain('run.log')
  // A file in a folder shows the folder after its name.
  expect(open).toContain('>logs<')
  expect(open.replace(/<!-- -->/g, '')).toMatch(/2 kB · 5m/i)
  expect(open).toContain('data-path="scratchpad:logs/run.log"')
})

it('says when it is empty, full, or longer than the listing', () => {
  expect(render(listing({ files: [], count: 0, bytes: 0 }))).toContain('The agent puts helper scripts')
  expect(render(listing({ full: true }))).toContain('The scratchpad is full')
  expect(render(listing({ count: 900 }))).toContain('Showing the newest 2 of 900 files.')
})
