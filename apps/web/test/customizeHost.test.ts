// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Which host Customize shows: its own choice, whatever the window shows.

const state = vi.hoisted(() => ({
  computers: [] as { id: string; name: string; status: string; hostId?: string }[],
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
const answers = vi.hoisted(() => ({
  call: (_host: string, _method: string, ..._args: unknown[]): Promise<unknown> => Promise.resolve([]),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: String,
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key)),
}))
vi.mock('../src/hosts', () => ({ ownHostId: () => 'mac', LOCAL_HOST: 'local' }))
vi.mock('../src/ipc', () => {
  const on = (host: string, method: string, ...args: unknown[]) => answers.call(host, method, ...args)
  const bound = new Map<string, unknown>()
  return {
    invokeForQueryOn: on,
    invokeUncachedOn: on,
    invokeOn: on,
    invoke: (method: string) => on('mac', method),
    invokerFor: (host: string) => {
      if (!bound.has(host)) bound.set(host, (method: string, ...args: unknown[]) => on(host, method, ...args))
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

it('lists every host’s servers once under All hosts, and opens a host’s own page for its step', async () => {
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

/** Two hosts with the same server on, whose changes are kept; `refuse` says what a host fails. */
function sharedServers(refuse: (host: string, method: string) => boolean = () => false) {
  const usual = answers.call
  const calls: [string, string, ...unknown[]][] = []
  const has: Record<string, { enabled: boolean } | undefined> = { mac: { enabled: true }, studio: { enabled: true } }
  answers.call = async (host, method, ...args) => {
    if (method === 'mcpConnectors.status') {
      const base = server(host)
      const kept = has[host]
      const docs = {
        ...base,
        connection: {
          ...base.connection,
          id: `docs-${host}`,
          name: 'docs',
          enabled: kept?.enabled,
          transport: { type: 'http', url: 'https://docs.example/mcp', headerSecretRefs: {} },
        },
        status: kept?.enabled ? 'connected' : 'disabled',
        granted: [{ provider: 'codex', accountId: 'default', tools: [] }],
      }
      return { hostId: host, connections: kept ? [docs] : [], accounts: [], canAdminister: true, loginChoice: true }
    }
    if (method === 'mcpConnectors.save' || method === 'mcpConnectors.remove') {
      calls.push([host, method, ...args])
      if (refuse(host, method)) throw new Error('Host said no')
      has[host] = method === 'mcpConnectors.remove' ? undefined : { enabled: (args[0] as { enabled: boolean }).enabled }
      return { ...(args[0] as object), id: `docs-${host}` }
    }
    if (method === 'mcpConnectors.turnOn') return { tools: [] }
    if (method === 'toolSync.status') {
      const tool = {
        kind: 'mcp',
        name: 'docs',
        transport: { type: 'http', url: 'https://docs.example/mcp', headers: [] },
        providers: ['codex'],
        tools: {},
      }
      const portable = has[host] ? { 'mcp:docs': tool } : {}
      return { ...((await usual(host, method)) as object), hostId: host, portable, remotes: [] }
    }
    return usual(host, method)
  }
  return calls
}
const openDocs = async () => {
  render(place())
  await pick(/^All hosts$/)
  section(/^MCP servers/)
  fireEvent.click(await screen.findByRole('button', { name: /^Docs.*MacBook, Studio/ }))
  return screen.getByRole('complementary', { name: 'Docs' })
}

it('turns an item off on every host at once, and keeps one host’s failure beside it', async () => {
  let refused = true
  const calls = sharedServers((host) => refused && host === 'studio')
  const details = await openDocs()
  fireEvent.click(within(details).getByRole('button', { name: 'Turn off everywhere' }))
  await within(details).findByText('Host said no')
  // The other host is off all the same.
  await waitFor(() =>
    expect(within(details).getByRole('switch', { name: 'Docs on MacBook' }).getAttribute('aria-checked')).toBe('false'),
  )
  refused = false
  fireEvent.click(within(details).getByRole('button', { name: 'Try again' }))
  await waitFor(() =>
    expect(within(details).getByRole('switch', { name: 'Docs on Studio' }).getAttribute('aria-checked')).toBe('false'),
  )
  expect(calls.map(([host]) => host)).toEqual(['mac', 'studio', 'studio'])
})

it('removes from every host after one question that names them and their keys', async () => {
  const calls = sharedServers()
  const details = await openDocs()
  fireEvent.click(within(details).getByRole('button', { name: 'Remove' }))
  const dialog = await screen.findByRole('alertdialog')
  within(dialog).getByText('It is removed from: MacBook, Studio.')
  within(dialog).getByText('The keys and sign-ins saved for it are deleted on each of them.')
  within(dialog).getByText('Not reachable now, so nothing changes there: Old PC.')
  expect(calls).toEqual([])
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Docs/ })).toBeNull())
  expect(calls).toEqual([
    ['mac', 'mcpConnectors.remove', 'docs-mac'],
    ['studio', 'mcpConnectors.remove', 'docs-studio'],
  ])
})

it('removes from one host and leaves the others', async () => {
  const calls = sharedServers()
  const details = await openDocs()
  fireEvent.click(within(details).getByRole('button', { name: 'Actions for Studio' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove from Studio' }))
  const dialog = await screen.findByRole('alertdialog')
  within(dialog).getByText('It stays on: MacBook.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
  await within(details).findByText('Not added')
  expect(calls).toEqual([['studio', 'mcpConnectors.remove', 'docs-studio']])

  // It can be given back from the same place, with no key taken along.
  fireEvent.click(within(details).getByRole('button', { name: 'Add on Studio' }))
  await within(details).findByRole('switch', { name: 'Docs on Studio' })
  expect(calls[1]).toMatchObject(['studio', 'mcpConnectors.save', { transport: { headerSecretRefs: {} } }])
})

it('adds a server to the ticked hosts, with a host that is away left out', async () => {
  const calls = sharedServers()
  render(place())
  await pick(/^All hosts$/)
  section(/^MCP servers/)
  fireEvent.click(await screen.findByRole('button', { name: 'Add server' }))
  const dialog = await screen.findByRole('alertdialog')
  const tick = (name: RegExp) => within(dialog).getByRole('checkbox', { name })
  expect(tick(/MacBook/).getAttribute('aria-checked')).toBe('true')
  expect(tick(/Old PC\s*Offline/).getAttribute('aria-checked')).toBe('false')
  fireEvent.click(tick(/Studio/))
  fireEvent.change(within(dialog).getByLabelText('Address'), { target: { value: 'https://wiki.example/mcp' } })
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }))
  await waitFor(() => expect(calls).toHaveLength(1))
  expect(calls[0]).toMatchObject(['mac', 'mcpConnectors.save', { transport: { url: 'https://wiki.example/mcp' } }])
})

/** Hosts with the shared server that can keep a change for Old PC; what they keep, and what Old PC is asked. */
function keepsForOld() {
  const calls = sharedServers()
  const usual = answers.call
  const state_ = { pending: [] as { id: string; want: unknown }[], asked: [] as unknown[], answered: [] as string[] }
  state.computers[2] = { ...state.computers[2]!, hostId: 'old-durable' }
  answers.call = async (host, method, ...args) => {
    if (method === 'toolSync.status')
      return {
        ...((await usual(host, method)) as object),
        pending: host === 'mac' ? [...state_.pending] : [],
        asked: host === 'old' ? [...state_.asked] : [],
        links: [],
      }
    if (method === 'toolSync.hold') {
      state_.pending = [args[0] as { id: string; want: unknown }]
      return undefined
    }
    if (method === 'toolSync.unhold') state_.pending = []
    if (method === 'toolSync.answered') {
      state_.answered.push(args[0] as string)
      state_.asked = []
    }
    return usual(host, method, ...args)
  }
  return { calls, kept: state_ }
}

it('asks a host that is away once it is back, and lets the person cancel that', async () => {
  const { calls, kept } = keepsForOld()
  const details = await openDocs()
  fireEvent.click(within(details).getByRole('button', { name: 'Turn off everywhere' }))
  await waitFor(() => expect(kept.pending).toHaveLength(1))
  expect(kept.pending[0]).toMatchObject({
    to: { hostId: 'old-durable', name: 'Old PC' },
    name: 'docs',
    want: { do: 'change', on: false },
  })
  await waitFor(() => expect(calls.map(([host]) => host)).toEqual(['mac', 'studio']))
})

it('shows what waits for a host, with Cancel', async () => {
  const { kept } = keepsForOld()
  const details = await openDocs()
  fireEvent.click(within(details).getByRole('button', { name: 'Actions for Old PC' }))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove when it is back' }))
  const dialog = await screen.findByRole('alertdialog')
  within(dialog).getByText('Not reachable now: Old PC. Removing it is confirmed there when it is back.')
  within(dialog).getByText('It stays on: MacBook, Studio.')
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }))
  await within(details).findByText('Waiting to be removed when it is back')
  expect(kept.pending).toMatchObject([{ want: { do: 'remove' } }])
  fireEvent.click(within(details).getByRole('button', { name: 'Cancel on Old PC' }))
  await within(details).findByText('Offline')
  expect(kept.pending).toEqual([])
})

it('tells a host that is back what was asked, and changes nothing until someone there agrees', async () => {
  const { calls, kept } = keepsForOld()
  const asked = {
    id: 'c1',
    to: { hostId: 'old-durable', name: 'Old PC' },
    from: 'MacBook',
    at: 1,
    kind: 'mcp',
    name: 'docs',
    shown: 'https://docs.example/mcp',
    same: 'x',
    want: { do: 'remove' },
    itemId: 'docs-old',
    changed: true,
    here: 'https://docs.example/v2',
  }
  kept.asked = [asked]
  state.computers[2] = { ...state.computers[2]!, status: 'connected' }
  localStorage.setItem('ramu.customize.host', 'old')
  render(place())
  section(/^MCP servers/)
  const notice = await screen.findByRole('region', { name: 'Asked while this host was away' })
  within(notice).getByText('Asked from MacBook: remove it here, with its saved keys and sign-ins.')
  within(notice).getByText(
    'It is different here now: https://docs.example/v2. It was asked for: https://docs.example/mcp.',
  )
  expect(calls).toEqual([])
  fireEvent.click(within(notice).getByRole('button', { name: 'Remove here' }))
  await waitFor(() => expect(kept.answered).toEqual(['c1']))
  expect(calls).toEqual([['old', 'mcpConnectors.remove', 'docs-old']])
})

it('leaves the item alone when the person keeps it', async () => {
  const { calls, kept } = keepsForOld()
  kept.asked = [
    { id: 'c2', kind: 'mcp', name: 'docs', from: 'MacBook', want: { do: 'change', on: false }, itemId: 'd' },
  ]
  state.computers[2] = { ...state.computers[2]!, status: 'connected' }
  localStorage.setItem('ramu.customize.host', 'old')
  render(place())
  section(/^MCP servers/)
  fireEvent.click(await screen.findByRole('button', { name: 'Keep as it is' }))
  await waitFor(() => expect(kept.answered).toEqual(['c2']))
  expect(calls).toEqual([])
})
