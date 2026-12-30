// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Which host Customize shows: its own choice, whatever the window shows.

const state = vi.hoisted(() => ({
  computers: [] as { id: string; name: string; status: string }[],
  activeHost: 'mac',
  select: vi.fn(),
  turnOns: [] as { host: string; reject(error: Error): void }[],
  notified: [] as [string, string][],
}))
const nameOf = (id: string) => state.computers.find((computer) => computer.id === id)?.name ?? id

const server = (host: string) => ({
  connection: {
    id: `on-${host}`,
    name: `${host}srv`,
    hostId: host,
    revision: 'r1',
    serviceAccountId: 'default',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: `https://${host}.example/mcp`, headerSecretRefs: {} },
  },
  status: 'not-connected',
})
const answers = vi.hoisted(() => ({ call: (_host: string, _method: string): Promise<unknown> => Promise.resolve([]) }))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: String,
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key)),
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'mac', LOCAL_HOST: 'local' }))
vi.mock('../src/ipc', () => {
  const on = (host: string, method: string) => answers.call(host, method)
  const bound = new Map<string, unknown>()
  return {
    invokeForQueryOn: on,
    invokeUncachedOn: on,
    invokeOn: on,
    invoke: (method: string) => on('mac', method),
    invokerFor: (host: string) => {
      if (!bound.has(host)) bound.set(host, (method: string) => on(host, method))
      return bound.get(host)
    },
    ramu: { on: () => () => {}, invoke: async () => undefined },
  }
})
vi.mock('../src/workspace/computers', () => ({
  useComputers: () => (state.computers.length ? { current: 'mac', scope: null, computers: state.computers } : null),
  StatusDot: () => null,
  statusText: (status: string) => status,
}))
const Shown = createContext('mac')
vi.mock('../src/workspace/HostProvider', async () => {
  const { invokerFor } = await import('../src/ipc')
  const useHostId = () => useContext(Shown)
  return {
    HostProvider: ({ hostId, children }: { hostId: string; children: ReactNode }) =>
      createElement(Shown.Provider, { value: hostId }, children),
    useHostId,
    useHost: () => ({ id: useHostId(), isLocal: false, invoke: invokerFor(useHostId()) }),
    useHostConnection: () => ({ offline: false, connecting: false, name: nameOf(useHostId()) }),
  }
})
vi.mock('../src/workspace/HostContent', () => ({
  HostContent: ({ host, children }: { host: string; children: ReactNode }) =>
    createElement(Shown.Provider, { value: host }, children),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: state.activeHost, select: state.select }),
}))
vi.mock('../src/workspace/workspace', () => {
  const runtime = { on: () => () => {} }
  const store = { composing: null, projects: [], tasks: [] }
  return { useHostRuntime: () => runtime, useWorkspace: () => store, onHostEvent: () => () => {} }
})
vi.mock('../src/settings/DevicePermissions', () => ({ useMayUse: () => true, PermissionNeeded: () => null }))
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
  useOptionalAppSettings: () => null,
}))
vi.mock('../src/chat/Notifications', () => ({
  notifyError: (text: string, source: string) => state.notified.push([text, source]),
}))

const { CustomizePage } = await import('../src/connectors/CustomizePage')
const { openToolSettings } = await import('../src/connectors/openToolSettings')
const { SectionMount } = await import('../src/navigation/SectionLayout')

const place = (active = true) =>
  createElement(
    QueryClientProvider,
    { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
    createElement(SectionMount, { section: 'customize', active, children: createElement(CustomizePage) }),
  )
const picker = () => screen.queryByRole('button', { name: /^Host Customize shows/ })
const pick = async (name: RegExp) => {
  fireEvent.click(picker()!)
  fireEvent.click(await screen.findByRole('menuitemradio', { name }))
}
const section = (name: RegExp) =>
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Customize' })).getByRole('button', { name }))

beforeEach(() => {
  localStorage.clear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
  state.computers = [
    { id: 'mac', name: 'MacBook', status: 'connected' },
    { id: 'studio', name: 'Studio', status: 'connected' },
    { id: 'old', name: 'Old PC', status: 'disconnected' },
  ]
  state.activeHost = 'mac'
  state.select.mockClear()
  state.turnOns = []
  state.notified = []
  answers.call = async (host, method) => {
    if (method === 'mcpConnectors.status')
      return { hostId: host, connections: [server(host)], accounts: [], canAdminister: true, loginChoice: true }
    if (method === 'mcpConnectors.found') return { servers: [] }
    if (method === 'settings.app.get') return {}
    if (method === 'identities.get') return { settings: { identities: [], accounts: {} } }
    if (method === 'channels.list') return { channels: [] }
    if (method === 'memory.get') return { memories: [], dreamedAt: null, dreaming: false, error: null }
    if (method === 'learning.get') return { skills: [] }
    if (method === 'toolSync.status')
      return { hostName: nameOf(host), availability: {}, portable: {}, skipped: [], waiting: [], asThere: {} }
    if (method === 'mcpConnectors.turnOn') return new Promise((_, reject) => state.turnOns.push({ host, reject }))
    return []
  }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('opens on the host on screen first, then on the one last chosen here, also after a restart', async () => {
  state.activeHost = 'studio'
  const view = render(place())
  act(() => openToolSettings('mcp'))
  await screen.findByText('Studiosrv')
  await pick(/MacBook/)
  await screen.findByText('Macsrv')
  // The section stays, and the window's own host is left alone.
  expect(state.select).not.toHaveBeenCalled()
  view.unmount()

  // A window that starts again shows its own thread's host; Customize still opens on its own.
  await act(async () => {})
  render(place())
  act(() => openToolSettings('mcp'))
  await screen.findByText('Macsrv')
  expect(screen.queryByText('Studiosrv')).toBeNull()
})

it('opens a link on the host it is about, and goes back to the chosen one on the next visit', async () => {
  const view = render(place(false))
  view.rerender(place(true))
  act(() => openToolSettings('mcp', 'on-studio', 'studio'))
  // Its details are open, on that host.
  await waitFor(() => expect(screen.getAllByText('Studiosrv').length).toBeGreaterThan(1))
  expect(picker()!.textContent).toContain('Studio')
  view.rerender(place(false))
  view.rerender(place(true))
  await screen.findByText('Macsrv')
  expect(screen.queryByText('Studiosrv')).toBeNull()
})

it('leaves an action running on its own host, and tells its end there', async () => {
  render(place())
  act(() => openToolSettings('mcp', undefined, 'studio'))
  await screen.findByText('Studiosrv')
  fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
  await waitFor(() => expect(state.turnOns).toHaveLength(1))
  await pick(/MacBook/)
  await screen.findByText('Macsrv')
  // The same button of the other host is free.
  expect(screen.getByRole('button', { name: 'Turn on' }).hasAttribute('disabled')).toBe(false)
  await act(async () => state.turnOns[0]!.reject(new Error('The server refused')))
  await waitFor(() => expect(state.notified).toEqual([['The server refused', 'Studio']]))
  expect(state.turnOns.map(({ host }) => host)).toEqual(['studio'])
  expect(screen.queryByText('The server refused')).toBeNull()
})

it('says that a chosen host is away and offers the others', async () => {
  localStorage.setItem('ramu.customize.host', 'old')
  render(place())
  await screen.findByText(/Old PC is not reachable/)
  expect(picker()!.textContent).toContain('Old PC')
  fireEvent.click(picker()!)
  expect((await screen.findByRole('menuitemradio', { name: /Old PC/ })).textContent).toContain('Offline')
  fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
  // Memory goes on with what the other hosts hold, and keeps nothing new while its host is away.
  section(/^Memory/)
  await screen.findByText('This host is not reachable, so its memories are not listed.')
  expect(screen.getByRole('button', { name: 'Add' }).getAttribute('aria-disabled')).toBe('true')
})

it('shows no picker with one host, and opens on it when the chosen one was forgotten', async () => {
  localStorage.setItem('ramu.customize.host', 'studio')
  state.computers = [{ id: 'mac', name: 'MacBook', status: 'connected' }]
  render(place())
  act(() => openToolSettings('mcp'))
  await screen.findByText('Macsrv')
  expect(picker()).toBeNull()
  expect(screen.queryByText('MacBook')).toBeNull()
})

it('does not offer All hosts yet', async () => {
  render(place())
  fireEvent.click(picker()!)
  await screen.findByRole('menuitemradio', { name: /Studio/ })
  expect(screen.queryByRole('menuitemradio', { name: 'All hosts' })).toBeNull()
})

it('lists every host’s servers once under All hosts, and opens a host’s own page for its step', async () => {
  localStorage.setItem('ramu.customize.allHosts', 'on')
  const usual = answers.call
  answers.call = async (host, method) => {
    if (method !== 'mcpConnectors.status') return usual(host, method)
    const docs = server(host)
    const shared = {
      ...docs,
      connection: {
        ...docs.connection,
        id: `docs-${host}`,
        name: 'docs',
        transport: { ...docs.connection.transport, url: 'https://docs.example/mcp' },
      },
      status: host === 'studio' ? 'sign-in-required' : 'connected',
      granted: host === 'studio' ? [] : [{ provider: 'codex', accountId: 'default', tools: [] }],
    }
    return { hostId: host, connections: [shared, docs], accounts: [], canAdminister: true, loginChoice: true }
  }
  render(place())
  await pick(/^All hosts$/)
  section(/^MCP servers/)
  const list = await screen.findByRole('list', { name: 'On your hosts' })
  await within(list).findByText('Studiosrv')
  const row = within(list).getByRole('button', { name: /^Docs/ })
  expect(row.textContent).toContain('Sign in on Studio')
  // Old PC is away, so nothing is said to be on all hosts.
  expect(row.textContent).toContain('MacBook, Studio')
  expect(row.textContent).not.toContain('All hosts')
  screen.getByText('Old PC is not reachable, so what it has is not listed.')

  fireEvent.click(row)
  const details = screen.getByRole('complementary', { name: 'Docs' })
  within(details).getByText('Offline')
  fireEvent.click(within(details).getByRole('button', { name: 'Sign in on Studio' }))
  await waitFor(() => expect(picker()!.textContent).toContain('Studio'))
  expect(screen.queryByRole('list', { name: 'On your hosts' })).toBeNull()
})

it('keeps the other hosts’ items when one cannot be read', async () => {
  localStorage.setItem('ramu.customize.allHosts', 'on')
  const usual = answers.call
  let fails = true
  answers.call = async (host, method) => {
    if (method === 'mcpConnectors.status' && host === 'studio' && fails) throw new Error('Too slow')
    return usual(host, method)
  }
  render(place())
  await pick(/^All hosts$/)
  section(/^MCP servers/)
  await screen.findByText('Macsrv')
  const notice = await screen.findByText(/Studio could not be read: Too slow/)
  fails = false
  fireEvent.click(within(notice).getByRole('button', { name: 'Try again' }))
  await screen.findByText('Studiosrv')
})
