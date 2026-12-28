// @vitest-environment jsdom
import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { rememberClosedTabs, takeClosedTab } from '@ramu/shared/closedBrowserTabs'
import type { BrowserTabInfo } from '@ramu/shared/types/browser'

const state = vi.hoisted(() => ({
  invoke: vi.fn(),
  save: vi.fn(async () => {}),
  isLocal: true,
  servers: [] as object[],
  sources: [] as object[],
  profiles: [] as object[],
  kept: new Map<string, string>(),
}))
const answer = async (method: string) =>
  method.endsWith('importSources')
    ? state.sources
    : method.endsWith('profiles.list') || method.endsWith('.profiles')
      ? { profiles: state.profiles }
      : null
vi.mock('../src/ipc', () => ({ ramu: { invoke: state.invoke }, invokeOn: state.invoke }))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: {
    getItem: (key: string) => state.kept.get(key) ?? null,
    setItem: (key: string, value: string) => state.kept.set(key, value),
    subscribe: () => () => {},
  },
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'host', isLocal: state.isLocal, status: 'connected', invoke: state.invoke }),
}))
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => ({ computers: [{ id: 'host', name: 'Studio' }] }),
}))
vi.mock('../src/chat/ThreadServers', () => ({ useThreadServers: () => ({ servers: state.servers }) }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: { agentBrowser: { defaultProfileId: 'default' } }, save: state.save }),
}))
vi.mock('../src/settings/BrowserImportWizard', () => ({
  BrowserImportWizard: ({ source, onKept }: { source: { name: string }; onKept(kept: object): void }) =>
    createElement('button', { onClick: () => onKept({ id: 'work', name: 'Work' }) }, `wizard ${source.name}`),
}))
import { BrowserStart } from '../src/views/BrowserStart'

const chrome = { id: 'chrome', name: 'Chrome', installed: true, supported: true }
const onOpen = vi.fn()
const onProfile = vi.fn()
const show = async (profileId = 'default') => {
  const view = createElement(BrowserStart, {
    taskId: 'thread',
    engine: 'desktop',
    profileId,
    onProfile,
    onOpen,
    onShown() {},
  })
  render(createElement(QueryClientProvider, { client: new QueryClient() }, view))
  await waitFor(() => expect(screen.getByText('Profile: Default')).toBeTruthy())
}
const offer = () => screen.queryByText('Use your sign-ins here')

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  state.invoke.mockReset().mockImplementation(answer)
  state.save.mockClear()
  onOpen.mockReset()
  onProfile.mockReset()
  state.isLocal = true
  state.servers = []
  state.sources = []
  state.profiles = [{ id: 'default', name: 'Default', builtin: true, temporary: false, createdAt: null }]
  state.kept.clear()
})
afterEach(() => {
  cleanup()
  while (takeClosedTab('host', 'thread'));
  vi.unstubAllGlobals()
})

it('is one quiet line when there is nothing to offer', async () => {
  await show()
  expect(screen.getByText('Type an address or search')).toBeTruthy()
  for (const part of ['Running here', 'Recent', 'Use your sign-ins here']) expect(screen.queryByText(part)).toBeNull()
})

it('opens the thread’s own servers and the pages closed in it', async () => {
  const server = { taskId: 'thread', pid: 1, host: '127.0.0.1', process: 'node', owner: { kind: 'agent' } }
  state.servers = [
    { ...server, port: 3000, name: 'web · dev', web: true },
    { ...server, port: 9229, name: 'debugger', web: false },
  ]
  const closed = (url: string, title: string) => ({ url, title, profileId: 'work' }) as BrowserTabInfo
  rememberClosedTabs('host', 'thread', [
    closed('https://docs.test/guide?token=secret', 'Guide'),
    closed('https://docs.test/login', 'Sign in'),
  ])
  await show()
  fireEvent.click(screen.getByText('web · dev'))
  expect(onOpen).toHaveBeenLastCalledWith('http://localhost:3000')
  expect(screen.queryByText('debugger')).toBeNull()
  fireEvent.click(screen.getByText('Guide'))
  expect(onOpen).toHaveBeenLastCalledWith('https://docs.test/guide', 'work')
  expect(screen.queryByText('Sign in')).toBeNull()
  expect(document.body.innerHTML).not.toContain('secret')
  expect(screen.queryByText('Type an address or search')).toBeNull()
})

it('offers to copy sign-ins once, and Not now ends the offer for good', async () => {
  state.sources = [chrome, { id: 'safari', name: 'Safari', installed: true, supported: false }]
  await show()
  await waitFor(() => expect(offer()).toBeTruthy())
  expect(screen.getByText('Copy them from Chrome, only for the websites you choose.')).toBeTruthy()
  // Looking at which browsers are installed is all that happened.
  expect(state.invoke.mock.calls.some(([method]) => /inspect|import\.profiles|run/i.test(method))).toBe(false)
  fireEvent.click(screen.getByText('Not now'))
  expect(offer()).toBeNull()
  cleanup()
  await show()
  expect(offer()).toBeNull()
})

it('uses the copied profile for this tab, and for new tabs only when asked', async () => {
  state.sources = [chrome]
  await show('work')
    .catch(() => {})
    .then(() => waitFor(() => expect(offer()).toBeTruthy()))
  fireEvent.click(screen.getByText('Import…'))
  fireEvent.click(screen.getByText('wizard Chrome'))
  expect(onProfile).toHaveBeenCalledWith('work')
  expect(offer()).toBeNull()
  expect(screen.getByText('This tab uses Work, with the sign-ins you copied.')).toBeTruthy()
  expect(state.save).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Use for new tabs'))
  expect(state.save).toHaveBeenCalledWith({
    agentBrowser: expect.objectContaining({ defaultProfileId: 'work' }),
  })
})

it('makes no offer after an import, without a browser to copy from, or away from the host’s computer', async () => {
  state.sources = [{ ...chrome, supported: false }]
  await show()
  expect(offer()).toBeNull()
  cleanup()
  state.sources = [chrome]
  state.profiles = [...state.profiles, { id: 'work', name: 'Work', builtin: false, temporary: false, importedAt: 5 }]
  await show()
  expect(offer()).toBeNull()
  cleanup()
  state.profiles = state.profiles.slice(0, 1)
  state.isLocal = false
  state.invoke.mockClear()
  await show()
  expect(offer()).toBeNull()
  expect(state.invoke.mock.calls.some(([method]) => method.endsWith('importSources'))).toBe(false)
})
