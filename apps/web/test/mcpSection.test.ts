// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

// Another host's MCP servers: whatever becomes of a call to it, the page says so and can be left.

type Row = {
  connection: Record<string, unknown> & { id: string; name: string }
  status: string
  granted?: unknown[]
  toolCount?: number
  signingIn?: boolean
  changes?: unknown
}
const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  turnOns: [] as { id: string; resolve(): void; reject(error: Error): void }[],
  notified: [] as [string, string][],
  invoke: vi.fn(),
  changed: new Set<() => void>(),
}))
vi.mock('../src/i18n', () => ({
  useLanguage() {},
  formatLocale: () => 'en',
  formatCount: String,
  t: (text: string, values: Record<string, unknown> = {}) =>
    text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? key)),
}))
vi.mock('../src/ipc', () => ({
  invokeForQueryOn: (_: string, method: string, ...args: unknown[]) => state.invoke(method, ...args),
  invokeUncachedOn: (_: string, method: string, ...args: unknown[]) => state.invoke(method, ...args),
  invokeOn: (_: string, method: string, ...args: unknown[]) => state.invoke(method, ...args),
  invoke: async () => undefined,
  invokerFor: () => state.invoke,
  ramu: { on: () => () => {}, invoke: async () => undefined },
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostProvider', () => {
  const host = { id: 'studio', isLocal: false, invoke: state.invoke }
  return {
    useHost: () => host,
    useHostId: () => 'studio',
    useHostConnection: () => ({ offline: false, connecting: false, name: 'Studio' }),
  }
})
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: 'studio', select: () => {} }),
}))
vi.mock('../src/workspace/workspace', () => {
  const runtime = {
    on: (event: string, listen: () => void) => {
      if (event === 'mcp:changed') state.changed.add(listen)
      return () => void state.changed.delete(listen)
    },
  }
  return { useHostRuntime: () => runtime, useWorkspace: () => ({ composing: null }), onHostEvent: () => () => {} }
})
vi.mock('../src/settings/AppSettings', () => ({
  useAppSettings: () => ({ preferences: {} }),
  useOptionalAppSettings: () => null,
}))
vi.mock('../src/chat/Notifications', () => ({
  notifyError: (text: string, source: string) => state.notified.push([text, source]),
}))
const { McpSection } = await import('../src/connectors/McpSection')
const { STILL_WAITING_MS } = await import('../src/connectors/hostWork')

const row = (id: string, extra: Partial<Row> = {}): Row => ({
  connection: {
    id,
    name: id,
    hostId: 'studio',
    revision: 'r1',
    serviceAccountId: 'default',
    enabled: true,
    providers: ['codex'],
    scope: { hostWide: true, projectIds: [] },
    transport: { type: 'http', url: `https://${id}.example/mcp`, headerSecretRefs: {} },
  },
  status: 'not-connected',
  ...extra,
})
const show = () =>
  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      createElement(McpSection, { onTaken: () => {} }),
    ),
  )
const buttons = (name: string) => screen.queryAllByRole('button', { name })
const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  state.rows = [row('alpha'), row('beta')]
  state.turnOns = []
  state.notified = []
  state.invoke.mockReset()
  state.invoke.mockImplementation(async (method: string, id: string) => {
    if (method === 'mcpConnectors.status')
      return { hostId: 'studio', connections: state.rows, accounts: [], canAdminister: true, loginChoice: true }
    if (method === 'mcpConnectors.found') return { servers: [] }
    if (method === 'settings.app.get') return {}
    if (method === 'identities.get') return { settings: { identities: [], accounts: {} } }
    if (method === 'channels.list') return { channels: [] }
    if (method === 'toolSync.status')
      return { hostName: 'Studio', availability: {}, portable: {}, skipped: [], waiting: [], asThere: {} }
    if (method === 'mcpConnectors.turnOn')
      return new Promise<void>((resolve, reject) => state.turnOns.push({ id, resolve, reject }))
    return []
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('turns on one server without holding up another, however often it is pressed', async () => {
  show()
  await screen.findAllByRole('button', { name: 'Turn on' })
  const [first, second] = buttons('Turn on')
  fireEvent.click(first!)
  fireEvent.click(first!)
  await settle()
  expect(state.turnOns.map(({ id }) => id)).toEqual(['alpha'])
  expect(buttons('Turn on')).toHaveLength(1)
  fireEvent.click(second!)
  await settle()
  expect(state.turnOns.map(({ id }) => id)).toEqual(['alpha', 'beta'])
  // The row ends on what the host has, not on another Turn on.
  state.rows = [row('alpha', { status: 'connected', granted: [{ provider: 'codex', tools: [] }], toolCount: 35 })]
  state.turnOns[0]!.resolve()
  await waitFor(() => expect(screen.getByText(/35 tools/)).toBeTruthy())
})

it('says it still waits, and Try again starts over only when the host has not done it', async () => {
  show()
  fireEvent.click((await screen.findAllByRole('button', { name: 'Turn on' }))[0]!)
  await settle()
  await act(async () => void (await vi.advanceTimersByTimeAsync(STILL_WAITING_MS)))
  expect(screen.getByText(/Still waiting for Studio/)).toBeTruthy()

  // The host is still at it: nothing is sent twice.
  state.rows = [row('alpha', { status: 'connecting' }), row('beta')]
  fireEvent.click(buttons('Try again')[0]!)
  await settle()
  expect(state.turnOns).toHaveLength(1)

  // It never got there: started over.
  state.rows = [row('alpha'), row('beta')]
  await act(async () => void (await vi.advanceTimersByTimeAsync(STILL_WAITING_MS)))
  fireEvent.click(buttons('Try again')[0]!)
  await settle()
  expect(state.turnOns).toHaveLength(2)

  // It had been done all along.
  state.rows = [row('alpha', { status: 'connected', granted: [{ provider: 'codex', tools: [] }], toolCount: 7 })]
  await act(async () => void (await vi.advanceTimersByTimeAsync(STILL_WAITING_MS)))
  fireEvent.click(buttons('Try again')[0]!)
  await waitFor(() => expect(screen.getByText(/7 tools/)).toBeTruthy())
  expect(state.turnOns).toHaveLength(2)
})

it('reads what the host has when the connection is lost in the middle', async () => {
  show()
  fireEvent.click((await screen.findAllByRole('button', { name: 'Turn on' }))[0]!)
  await settle()
  state.rows = [row('alpha', { status: 'connecting' }), row('beta')]
  state.turnOns[0]!.reject(new Error('Connection lost before the host answered'))
  await settle()
  // Still being connected there, so it is not offered again.
  expect(screen.getAllByText(/Connecting…/).length).toBeGreaterThan(0)
  expect(buttons('Turn on')).toHaveLength(1)
  // The other one was done before the answer was lost.
  fireEvent.click(buttons('Turn on')[0]!)
  await settle()
  state.rows = [row('beta', { status: 'connected', granted: [{ provider: 'codex', tools: [] }], toolCount: 7 })]
  state.turnOns[1]!.reject(new Error('Connection lost before the host answered'))
  await waitFor(() => expect(screen.getByText(/7 tools/)).toBeTruthy())
  expect(screen.queryByText(/Connection lost/)).toBeNull()
})

it('opens Edit while a server is being turned on, editable and closed by Cancel or Escape', async () => {
  for (const leave of ['Cancel', 'Escape']) {
    show()
    fireEvent.click((await screen.findAllByRole('button', { name: 'Turn on' }))[0]!)
    await settle()
    fireEvent.click(screen.getByText('Alpha', { exact: false }))
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    const dialog = await screen.findByRole('alertdialog')
    const name = within(dialog).getByRole('textbox', { name: 'Name' })
    expect(name.matches(':disabled')).toBe(false)
    expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
    if (leave === 'Escape') fireEvent.keyDown(dialog, { key: 'Escape' })
    else fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    cleanup()
  }
})

it('tells a failure with its host once the page is left', async () => {
  const page = show()
  fireEvent.click((await screen.findAllByRole('button', { name: 'Turn on' }))[0]!)
  await settle()
  page.unmount()
  state.turnOns[0]!.reject(new Error('Connection lost before the host answered'))
  await settle()
  expect(state.notified).toEqual([[expect.stringContaining('connection dropped'), 'Studio']])
})

const announce = () => act(async () => state.changed.forEach((listen) => listen()))
/** Answers one method for a test, and leaves the rest as they are. */
const answer = (method: string, reply: (...args: unknown[]) => unknown) => {
  const others = state.invoke.getMockImplementation()!
  state.invoke.mockImplementation(async (asked: string, ...args: unknown[]) =>
    asked === method ? reply(...args) : others(asked, ...args),
  )
}

it('says why an added server could not turn on, with Try again', async () => {
  state.rows = []
  answer('mcpConnectors.save', () => {
    state.rows = [row('deepwiki')]
    return row('deepwiki').connection
  })
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Add server' }))
  fireEvent.change(await screen.findByLabelText('Server URL'), { target: { value: 'https://deepwiki.example/mcp' } })
  fireEvent.click(buttons('Add server').at(-1)!)
  await waitFor(() => expect(state.turnOns.map(({ id }) => id)).toEqual(['deepwiki']))
  // The editor is gone while the server still connects.
  expect(screen.queryByLabelText('Server URL')).toBeNull()
  state.turnOns[0]!.reject(new Error('The disk is full'))
  await waitFor(() => expect(screen.getAllByText('The disk is full').length).toBeGreaterThan(0))
  fireEvent.click(buttons('Try again')[0]!)
  await settle()
  expect(state.turnOns).toHaveLength(2)
})

it('waits for the sign-in it started, whatever else changes meanwhile', async () => {
  const waits = { status: 'sign-in-required' }
  state.rows = [row('alpha', { ...waits, signingIn: false }), row('beta', waits)]
  answer('mcpConnectors.signIn', () => {
    state.rows = [row('alpha', { ...waits, signingIn: true }), row('beta', waits)]
    return { url: 'https://auth.example' }
  })
  show()
  fireEvent.click((await screen.findAllByRole('button', { name: 'Sign in' }))[0]!)
  await screen.findByText('Signing in…')
  // Another server's check, or this one's own.
  await announce()
  expect(screen.getByText('Signing in…')).toBeTruthy()
  expect(state.turnOns).toEqual([])
  state.rows = [row('alpha', { signingIn: false }), row('beta', waits)]
  await announce()
  await waitFor(() => expect(state.turnOns.map(({ id }) => id)).toEqual(['alpha']))
  expect(screen.queryByText('Signing in…')).toBeNull()
})

it('stops waiting when the sign-in timed out, also on a host that does not say one is open', async () => {
  const waits = { status: 'sign-in-required' }
  state.rows = [row('alpha', waits), row('beta')]
  answer('mcpConnectors.signIn', () => ({ url: 'https://auth.example' }))
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  await screen.findByText('Signing in…')
  await announce()
  expect(screen.getByText('Signing in…')).toBeTruthy()
  state.rows = [row('alpha', { ...waits, checkedAt: 5, reason: 'timed out' } as Partial<Row>), row('beta')]
  await announce()
  await waitFor(() => expect(screen.queryByText('Signing in…')).toBeNull())
  expect(state.turnOns).toEqual([])
})

it('names what a server changed, and keeps the choices after a look at it', async () => {
  const tool = { name: 'write', description: 'Deletes it all', inputSchema: { properties: { path: {} } } }
  const granted = [{ provider: 'codex', accountId: 'default', tools: [{ name: 'write', approval: 'always' }] }]
  const changes = { catalogRevision: 'c2', changed: ['write'], added: ['new'], removed: ['old'] }
  state.rows = [row('alpha', { status: 'connected', granted, changes })]
  answer('mcpConnectors.check', () => ({ catalogRevision: 'c2', tools: [tool] }))
  show()
  fireEvent.click(await screen.findByText('Alpha'))
  await screen.findByText('Changed: write · New, off for now: new · No longer there: old')
  await settle()
  fireEvent.click(screen.getByRole('button', { name: 'Review' }))
  await screen.findByText('Deletes it all')
  fireEvent.click(screen.getByRole('button', { name: 'Keep my choices' }))
  await waitFor(() => expect(state.invoke.mock.calls).toContainEqual(['mcpConnectors.acceptChanges', 'alpha', 'c2']))
})

it('follows one server from being added to being removed', async () => {
  const granted = [{ provider: 'codex', accountId: 'default', tools: [{ name: 'send', approval: 'connection' }] }]
  const on = { status: 'connected', granted }
  /** What the host says next. */
  const becomes = async (extra: Partial<Row> | null, enabled = true) => {
    const next = extra && row('alpha', extra)
    state.rows = next ? [{ ...next, connection: { ...next.connection, enabled } }] : []
    await announce()
  }
  const asked = (method: string) => state.invoke.mock.calls.filter(([name]) => name === method)
  const theSwitch = () => screen.getAllByRole('switch')[0]!
  state.rows = [row('alpha', { status: 'sign-in-required' })]
  answer('mcpConnectors.signIn', () => ({ url: 'https://auth.example' }))
  show()
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }))
  await becomes({ status: 'sign-in-required', signingIn: true })
  await screen.findByText('Signing in…')
  // Signed in, it is turned on by itself.
  await becomes({ signingIn: false })
  await waitFor(() => expect(state.turnOns).toHaveLength(1))
  state.rows = [row('alpha', on)]
  await act(async () => state.turnOns[0]!.resolve())
  fireEvent.click(await screen.findByText('Alpha'))
  await waitFor(() => expect(theSwitch().getAttribute('aria-checked')).toBe('true'))
  // An agent finds it down, then up again.
  await becomes({ ...on, status: 'failed', problem: { kind: 'service-unavailable' } } as Partial<Row>)
  await screen.findAllByText('Cannot be reached')
  expect(theSwitch().getAttribute('aria-checked')).toBe('true')
  await becomes(on)
  await waitFor(() => expect(screen.queryByText('Cannot be reached')).toBeNull())
  // Its sign-in ends, one tool needs more access, and it moves: each with what to do, and it stays on.
  await becomes({ ...on, status: 'sign-in-required', problem: { kind: 'sign-in-required' } } as Partial<Row>)
  await screen.findAllByRole('button', { name: 'Sign in' })
  await becomes({
    ...on,
    status: 'insufficient-permission',
    problem: { kind: 'insufficient-permission', moreAccess: true },
  } as Partial<Row>)
  await screen.findAllByText('A tool needs sign-in')
  expect(buttons('Sign in').length).toBeGreaterThan(0)
  await becomes({
    ...on,
    status: 'failed',
    problem: { kind: 'wrong-address', movedTo: 'https://new.example/mcp' },
  } as Partial<Row>)
  fireEvent.click(await screen.findByRole('button', { name: 'Use this address' }))
  await waitFor(() => expect(asked('mcpConnectors.save')).toHaveLength(1))
  expect(asked('mcpConnectors.save')[0]).toMatchObject([
    'mcpConnectors.save',
    { transport: { url: 'https://new.example/mcp' } },
    'alpha',
  ])
  // Another address is another server, so it says that it waits to be turned on.
  await becomes({ turnOnAgain: true } as Partial<Row>)
  await screen.findByText('Its address or command changed, so its tools have to be turned on again.')
  // On again, then off, then removed.
  await becomes(on)
  await waitFor(() => expect(theSwitch().getAttribute('aria-checked')).toBe('true'))
  fireEvent.click(theSwitch())
  await waitFor(() => expect(asked('mcpConnectors.save')).toHaveLength(2))
  expect(asked('mcpConnectors.save')[1]![1]).toMatchObject({ enabled: false })
  await becomes({ status: 'disabled', granted }, false)
  await waitFor(() => expect(theSwitch().getAttribute('aria-checked')).toBe('false'))
  await becomes(null)
  await waitFor(() => expect(screen.queryAllByText('Alpha')).toEqual([]))
  expect(state.notified).toEqual([])
})
