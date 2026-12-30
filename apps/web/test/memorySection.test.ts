// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Memory } from '@ramu/shared/types'

const state = vi.hoisted(() => ({
  notes: {} as Record<string, unknown[]>,
  down: new Set<string>(),
  broken: new Set<string>(),
  calls: [] as unknown[][],
  failed: vi.fn(),
}))
const call = (host: string) =>
  vi.fn(async (method: string, ...args: unknown[]) => {
    if (method === 'memory.get') {
      if (state.broken.has(host)) throw new Error('too old')
      return { memories: state.notes[host] ?? [], dreamedAt: null, dreaming: false, error: null }
    }
    if (method === 'projects.list') return [{ id: `${host}-shop`, name: 'Shop' }]
    if (method === 'memory.history') return [{ at: 1, actor: 'you', action: 'edit', before: { content: 'Old text' } }]
    state.calls.push([host, method, ...args])
    return method === 'memory.adopt' ? { added: 1, updated: 0 } : undefined
  })
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: String,
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key)),
}))
vi.mock('../src/ipc', () => {
  const on = new Map<string, ReturnType<typeof call>>()
  const invokerFor = (host: string) => on.get(host) ?? on.set(host, call(host)).get(host)!
  return {
    ramu: {},
    invokerFor,
    invokeUncachedOn: (host: string, method: string) => invokerFor(host)(method),
  }
})
vi.mock('../src/workspace/HostProvider', () => ({
  useHostId: () => 'mac',
  useHostConnection: () => ({ offline: false, connecting: false, name: 'mac' }),
}))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    current: 'mac',
    computers: ['mac', 'linux', 'server'].map((id) => ({
      id,
      name: id,
      status: state.down.has(id) ? 'offline' : 'connected',
    })),
  }),
}))
vi.mock('../src/workspace/workspace', () => ({
  onHostEvent: () => () => {},
  useWorkspace: () => ({ tasks: [], ui: { sidebar: 'customize' } }),
}))
vi.mock('../src/settings/AppSettings', () => ({ useOptionalAppSettings: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: state.failed }))
const { MemorySection } = await import('../src/memory/MemorySection')

const note = (id: string, extra: Partial<Memory> = {}): Memory => ({
  id,
  projectId: null,
  kind: 'feedback',
  title: id,
  content: `About ${id}`,
  tags: [],
  importance: 3,
  status: 'active',
  archivedReason: null,
  source: { actor: 'user' },
  createdAt: 1,
  updatedAt: 1,
  lastUsedAt: null,
  useCount: 0,
  expiresAt: null,
  ...extra,
})
type Asked = { id: string; host?: string } | null
const taken = vi.fn()
const page = (open: Asked = null) =>
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(MemorySection, { open, onTaken: taken }),
    ),
  )
const listed = () =>
  within(screen.getByRole('list', { name: 'Saved memories' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent ?? '')
const pick = async (filter: string, option: string) => {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${filter}`) }))
  fireEvent.click(await screen.findByRole('menuitemradio', { name: option }))
}
const dialog = () => screen.queryByRole('alertdialog')

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  state.down.clear()
  state.broken.clear()
  state.calls.length = 0
  taken.mockClear()
  state.failed.mockClear()
  const style = note('style', { kind: 'user' })
  state.notes = {
    mac: [style, note('build'), note('old', { status: 'archived' })],
    linux: [style, note('deploy')],
    server: [style],
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens on the shown host, and lists every host with a note they all keep once', async () => {
  page()
  await screen.findByText('build')
  expect(listed()).toHaveLength(2)
  await pick('Host', 'All hosts')
  await screen.findByText('deploy')
  expect(listed()).toHaveLength(3)
  expect(listed().filter((row) => row.includes('Every host'))).toHaveLength(1)
  // The picker at the top of Customize chooses which host's notes are listed alone.
  fireEvent.click(screen.getByRole('button', { name: /^Host/ }))
  expect((await screen.findAllByRole('menuitemradio')).map((item) => item.textContent)).toEqual([
    'This host',
    'All hosts',
  ])
})

it('says so when a search matches nothing, and lists the archived ones apart', async () => {
  page()
  await screen.findByText('build')
  const search = screen.getByRole('textbox', { name: 'Search memories' })
  fireEvent.change(search, { target: { value: 'nothing here' } })
  await screen.findByText('No memories match.')
  fireEvent.change(search, { target: { value: '' } })
  await pick('Status', 'Archived')
  await screen.findByText('old')
  expect(listed()).toHaveLength(1)
})

it('opens the exact note a link names, on another host and archived, and tells when it is gone', async () => {
  state.notes.linux!.push(note('build', { content: 'Linux copy', status: 'archived' }))
  const view = page({ id: 'build', host: 'linux' })
  await waitFor(() => expect(dialog()).not.toBeNull())
  expect(within(dialog()!).getByText('Linux copy')).toBeTruthy()
  expect(within(dialog()!).getByRole('button', { name: 'Restore' })).toBeTruthy()
  expect(taken).toHaveBeenCalled()
  view.unmount()

  page({ id: 'gone', host: 'mac' })
  await screen.findByText('That memory is no longer saved here.')
  expect(dialog()).toBeNull()
})

it('goes on without a host that is offline or cannot answer', async () => {
  state.down.add('server')
  state.broken.add('linux')
  page()
  await screen.findByText('build')
  await pick('Host', 'All hosts')
  await screen.findByText('server is not reachable, so its memories are not listed.')
  await screen.findByText(/linux's memories could not be read: too old/)
  expect(listed()).toHaveLength(2)
})

it('lists the other hosts when the shown one is offline', async () => {
  state.down.add('mac')
  page()
  await screen.findByText('deploy')
  expect(screen.getByText('This host is not reachable, so its memories are not listed.')).toBeTruthy()
})

it('changes a note on the host it is on, and shows what it said before', async () => {
  page({ id: 'deploy', host: 'linux' })
  await waitFor(() => expect(dialog()).not.toBeNull())
  fireEvent.click(within(dialog()!).getByRole('button', { name: 'History' }))
  await screen.findByText('Old text')
  fireEvent.click(within(dialog()!).getByRole('button', { name: 'Edit' }))
  const title = await screen.findByRole('textbox', { name: 'Title' })
  fireEvent.change(title, { target: { value: 'Deploying' } })
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save memory' }))
  })
  expect(state.calls).toEqual([['linux', 'memory.save', expect.objectContaining({ title: 'Deploying' }), 'deploy']])
  await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Title' })).toBeNull())
  expect(state.failed).not.toHaveBeenCalled()
})
