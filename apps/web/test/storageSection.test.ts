// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import type { StorageDiskUse, StorageItem, StorageSnapshot } from '@ramu/shared/storage'

vi.mock('../src/i18n', () => ({
  useLanguage() {},
  t: (text: string, values: Record<string, string | number> = {}) =>
    text.replace(/\{(\w+)\}/g, (_all, key) => String(values[key])),
}))
vi.mock('../src/ipc', () => ({ invokeOn: vi.fn() }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))

const { invokeOn } = await import('../src/ipc')
const { FreeUpSpace } = await import('../src/chat/FreeUpSpace')
const { StorageSection } = await import('../src/chat/StorageSection')
afterEach(cleanup)

const GB = 1024 ** 3
const items: StorageItem[] = [
  {
    id: 'worktree:done',
    category: 'worktree',
    label: 'Finished booking page',
    path: '/w/done',
    bytes: 3 * GB,
    taskId: 'done',
    thread: 'done',
    work: 'saved',
    removable: true,
    undo: 'on-remote',
  },
  {
    id: 'worktree:unpushed',
    category: 'worktree',
    label: 'Unpushed experiment',
    path: '/w/unpushed',
    bytes: 5 * GB,
    taskId: 'unpushed',
    thread: 'archived',
    work: 'unpushed',
    removable: true,
    undo: 'kept-in-git',
  },
  {
    id: 'trash',
    category: 'trash',
    label: 'Ramu’s trash',
    path: '/t',
    bytes: GB,
    removable: true,
    undo: 'none',
  },
]

/** Each row's text and how its checkbox starts: "true", "false" or "mixed". */
const rows = (html: string) =>
  [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map((match) => ({
    checked: /aria-checked="(\w+)"/.exec(match[0])?.[1],
    text: match[0].replace(/<[^>]+>/g, ' '),
  }))

const draw = (shown: StorageItem[]) =>
  renderToStaticMarkup(createElement(FreeUpSpace, { hostId: 'h', items: shown, onClose: () => {}, onFreed: () => {} }))

it('previews every removable item, checking only safe ones', () => {
  const html = draw(items)
  const row = (label: string) => rows(html).find((entry) => entry.text.includes(label))!
  expect(row('Finished booking page').checked).toBe('true')
  expect(row('Unpushed experiment').checked).toBe('false')
  expect(row('Unpushed experiment').text).toContain('Not pushed')
  expect(row('Ramu’s trash').checked).toBe('false')
  expect(html).toContain('1 checked')
  expect(html).toContain('Remove 3.0 GB')
})

it('gives every group a checkbox with its name, its count and what a press leaves out', () => {
  const sections = [...draw(items).matchAll(/<section[\s\S]*?<\/section>/g)].map((match) => match[0])
  const heads = sections.map((section) => /<h5[\s\S]*?<\/h5>/.exec(section)![0])
  expect(heads.map((head) => /aria-label="([^"]+)"/.exec(head)?.[1])).toEqual([
    'Everything in Safe to remove',
    'Everything in Holds work that is not pushed',
    'Everything in Can’t be undone',
  ])
  expect(heads.map((head) => /aria-checked="(\w+)"/.exec(head)?.[1])).toEqual(['true', 'false', 'false'])
  expect(heads[1]).toContain('1 left out')
  // Nothing in it may be taken together, so its checkbox does nothing.
  expect(heads[1]).toMatch(/aria-disabled="true"/)
  expect(heads[2]).not.toMatch(/aria-disabled="true"/)
})

it('says once what working threads hold instead of listing it', () => {
  const html = draw([
    ...items,
    { ...items[0]!, id: 'worktree:busy', taskId: 'busy', label: 'Working on it', busy: true },
  ])
  expect(html).not.toContain('Working on it')
  expect(html.replace(/<[^>]+>/g, ' ')).toMatch(/In use by working threads\s+3\.0 GB/)
})

const disk = (id: string, over: Partial<StorageDiskUse> = {}): StorageDiskUse => ({
  id,
  name: id,
  space: { freeBytes: 100 * GB, totalBytes: 466 * GB },
  low: false,
  critical: false,
  uses: ['worktrees'],
  ramuBytes: 9 * GB,
  totals: { worktree: 9 * GB },
  ...over,
})
const snapshot = (disks: StorageDiskUse[] | undefined, over: Partial<StorageSnapshot> = {}): StorageSnapshot => ({
  disk: { freeBytes: 14 * GB, totalBytes: 228 * GB },
  low: false,
  critical: false,
  ramuBytes: 2 * GB,
  totals: { logs: 2 * GB },
  items: [],
  measuredAt: 1,
  measuring: false,
  checksOnFree: true,
  ...(disks ? { disks } : {}),
  ...over,
})
const section = (data: StorageSnapshot) => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } })
  client.setQueryData(['storage', 'h'], data)
  return render(createElement(QueryClientProvider, { client }, createElement(StorageSection, { hostId: 'h' })))
}

it('shows a row for each disk with its own state and breakdown, and a drive that is not connected', () => {
  section(
    snapshot([
      disk('Drive', { low: true, space: { freeBytes: 18 * GB, totalBytes: 466 * GB } }),
      disk('Mac', { uses: ['data'], ramuBytes: 2 * GB, totals: { logs: 2 * GB } }),
      disk('Backup', { space: null, uses: ['repositories'], ramuBytes: 0, totals: {} }),
    ]),
  )
  expect(screen.getAllByRole('heading', { level: 3 }).map((each) => each.textContent)).toEqual([
    'Drive',
    'Mac',
    'Backup',
  ])
  expect(screen.getByText('18 GB free of 466 GB')).toBeTruthy()
  expect(screen.getAllByText('Low disk')).toHaveLength(1)
  expect(screen.getByText('Not connected')).toBeTruthy()
  expect(screen.getAllByRole('img')).toHaveLength(2)
  fireEvent.click(screen.getByText('Ramu holds 2.0 GB'))
  expect(screen.getAllByRole('definition').map((each) => each.textContent)).toEqual(['2.0 GB'])
})

it.each([
  ['a host with one disk', snapshot([disk('Mac', { space: { freeBytes: 14 * GB, totalBytes: 228 * GB } })])],
  ['an older host', snapshot(undefined)],
])('keeps the figures in the heading for %s', (_name, data) => {
  section(data)
  expect(screen.queryAllByRole('heading', { level: 3 })).toEqual([])
  expect(screen.getByRole('status').textContent).toBe('14 GB free of 228 GB')
  expect(screen.queryByText('Worktrees')).toBeNull()
})

it('lists one disk at a time, and removes only what is listed', async () => {
  const disks = [disk('Drive'), disk('Mac')]
  const [saved, , trash] = items
  const shown = [
    { ...saved!, disk: 'Drive', bytes: 3 * GB },
    { ...saved!, id: 'worktree:menu', path: '/w/menu', taskId: 'menu', label: 'Menu page', disk: 'Mac', bytes: GB },
    { ...trash!, disk: 'Mac' },
  ]
  render(createElement(FreeUpSpace, { hostId: 'h', items: shown, disks, onClose() {}, onFreed() {} }))
  expect(screen.getByText('Menu page').closest('li')!.textContent).toContain('Mac')
  expect(screen.getByRole('button', { name: /^Remove/ }).textContent).toContain(
    'Remove 3.0 GB from Drive, 1.0 GB from Mac',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Disk: All disks' }))
  await act(async () => fireEvent.click(await screen.findByRole('menuitemradio', { name: 'Mac' })))
  expect(screen.queryByText('Finished booking page')).toBeNull()
  vi.mocked(invokeOn).mockResolvedValue({ freedBytes: GB, removed: [], skipped: [] } as never)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /^Remove/ })))
  expect(vi.mocked(invokeOn).mock.calls.at(-1)?.slice(0, 3)).toEqual(['h', 'storage.free', ['worktree:menu']])
})

it('shows a worktree of no thread with its branch and state, and does not let one in use be checked', () => {
  const left = (name: string, over: Partial<StorageItem>): StorageItem => ({
    ...items[0]!,
    id: `worktree:/w/${name}`,
    path: `/w/${name}`,
    label: `shop/${name}`,
    taskId: undefined,
    thread: 'none',
    branch: `fix/${name}`,
    ...over,
  })
  const html = draw([
    left('merged', { merged: true }),
    left('used', { removable: false, blocked: { text: 'Used by {0}', values: { 0: 'Menu page' } } }),
  ])
  const row = (name: string) => rows(html).find((entry) => entry.text.includes(name))!
  expect(row('shop/merged')).toMatchObject({ checked: 'false' })
  expect(row('shop/merged').text).toMatch(/fix\/merged[\s\S]*Merged/)
  expect(row('shop/used').text).toContain('Used by Menu page')
  const used = [...html.matchAll(/<li[\s\S]*?<\/li>/g)].find((match) => match[0].includes('shop/used'))![0]
  expect(used).toMatch(/aria-disabled="true"/)
  expect(html).toContain('Nothing checked')
})

it('lists deleted projects’ folders in the trash and restores one', async () => {
  const folder = { stepId: 's1', name: 'Taxes', path: '/r/Taxes', count: 1, at: 1, goesAt: null }
  let folders = [folder]
  vi.mocked(invokeOn).mockImplementation((async (_host: string, method: string) => {
    if (method === 'trash.folders') return folders
    if (method === 'trash.restoreFolder') {
      folders = []
      return { state: 'restored', path: '/r/Taxes' }
    }
    return snapshot(undefined, { items: [], measuredAt: 1 })
  }) as never)
  const client = new QueryClient()
  render(
    createElement(QueryClientProvider, { client, children: createElement(StorageSection, { hostId: 'trash-host' }) }),
  )
  fireEvent.click(await screen.findByRole('button', { name: /Project folders in the trash/ }))
  expect(screen.getByText('Kept until the trash is emptied')).toBeTruthy()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restore Taxes' })))
  expect(invokeOn).toHaveBeenCalledWith('trash-host', 'trash.restoreFolder', 's1')
  expect(screen.queryByRole('button', { name: /Project folders in the trash/ })).toBeNull()
})
