// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  shownHost: 'local',
  thread: null as string | null,
  scope: '',
  offline: [] as string[],
}))
const NAMES: Record<string, string> = { local: 'This Mac', studio: 'Studio', mini: 'Mini' }
vi.mock('../src/ipc', () => ({
  ramu: { invoke: vi.fn(async () => ({ rssBytes: 0, cpu: 0 })), on: () => () => {} },
  invokeOn: vi.fn(async (_host: string, method: string) =>
    method === 'resources.snapshot' ? { threads: [], ramuBytes: 0, ramuCpu: 0, memory: null, cores: 8 } : [],
  ),
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'local', LOCAL_HOST: 'local' }))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({
    scope: state.scope,
    current: 'local',
    computers: Object.entries(NAMES).map(([id, name]) => ({
      id,
      name,
      status: state.offline.includes(id) ? 'offline' : 'connected',
    })),
  }),
  StatusDot: () => null,
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: state.shownHost }),
  HostProvider: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/workspace/workspace', () => ({
  useWorkspace: () => ({ composing: null, ui: { sidebar: 'projects', activeTaskId: state.thread } }),
}))
vi.mock('../src/workspace/hostOverview', () => ({ useHostOverviews: () => [] }))
vi.mock('../src/chat/StorageSection', () => ({ StorageSection: () => null }))
vi.mock('../src/chat/HostNotes', () => ({ StartNowButton: () => null }))
vi.mock('../src/chat/ThreadServers', () => ({ useOpenServer: () => ({}) }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/components/host-picker', () => ({
  hostPlaceName: (_id: string, name = '') => name,
  HostPicker: (props: { value: string; onChange: (id: string) => void }) =>
    createElement('button', { 'data-testid': 'host', onClick: () => props.onChange('mini') }, props.value),
}))

const { closeResources, openResources, ResourcesPage } = await import('../src/chat/ResourcesStatus')

const client = new QueryClient()
const page = () => createElement(QueryClientProvider, { client }, createElement(ResourcesPage))
const shown = async () => (await screen.findByTestId('host')).textContent

/** Looks at a thread on a host, then leaves it, as picking another place does. */
function readThread(view: ReturnType<typeof render>, host: string) {
  state.shownHost = host
  state.thread = 'task'
  view.rerender(page())
  state.thread = null
  view.rerender(page())
}
const open = (host?: string) => act(() => openResources(host))

afterEach(() => {
  act(() => closeResources())
  cleanup()
  state.offline = []
  state.scope = ''
})

it('starts on this computer until a thread has been opened, whatever the sidebar’s host filter shows', async () => {
  state.shownHost = 'local'
  state.scope = 'studio'
  render(page())
  open()
  expect(await shown()).toBe('local')
})

it('starts on the host of the last opened thread, and the switcher overrides it until the page closes', async () => {
  const view = render(page())
  readThread(view, 'studio')
  open()
  expect(await shown()).toBe('studio')
  act(() => screen.getByTestId('host').click())
  expect(await shown()).toBe('mini')
  act(() => closeResources())
  open()
  expect(await shown()).toBe('studio')
})

it('shows a host a link names, and goes back to the rule the next time', async () => {
  const view = render(page())
  readThread(view, 'studio')
  open('mini')
  expect(await shown()).toBe('mini')
  act(() => closeResources())
  open()
  expect(await shown()).toBe('studio')
})

it('shows this computer when the last thread’s host is offline', async () => {
  const view = render(page())
  readThread(view, 'studio')
  state.offline = ['studio']
  view.rerender(page())
  open()
  expect(await shown()).toBe('local')
})
