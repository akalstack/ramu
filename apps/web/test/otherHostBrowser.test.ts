// @vitest-environment jsdom
import { createElement, useSyncExternalStore } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { permissionRefusal } from '@ramu/shared/devicePermissions'
import { NO_PROJECT, type ComputerStatus, type ViewDescriptor } from '@ramu/shared/types'

type Listener = (payload: unknown, from?: string) => void
const state = vi.hoisted(() => ({
  listeners: new Map<string, Set<(payload: unknown, from?: string) => void>>(),
  call: (_host: string, _method: string, _args: unknown[]): unknown => new Promise(() => {}),
  calls: [] as { host: string; method: string; args: unknown[] }[],
}))
const emit = (channel: string, payload: unknown, from?: string) =>
  state.listeners.get(channel)?.forEach((listener) => listener(payload, from))
vi.mock('../src/ipc', () => {
  const on = (channel: string, listener: Listener) => {
    const held = state.listeners.get(channel) ?? new Set()
    state.listeners.set(channel, held.add(listener))
    return () => void held.delete(listener)
  }
  const invokeOn = async (host: string, method: string, ...args: unknown[]) => {
    state.calls.push({ host, method, args })
    return state.call(host, method, args)
  }
  const bound = new Map<string, unknown>()
  const invokerFor = (host: string) => {
    if (!bound.has(host)) bound.set(host, (method: string, ...args: unknown[]) => invokeOn(host, method, ...args))
    return bound.get(host)
  }
  const ramu = { hostId: 'local', on, invoke: invokerFor('local'), invokeOn }
  return { ramu, bridge: ramu, invoke: ramu.invoke, invokeOn, invokerFor, copyText: async () => {} }
})
/** Each host's own store, as the panes read it: the threads there and the tabs each one's panel has open. */
type Store = {
  tasks: { id: string; projectId: string; workspaceId: null }[]
  taskUi: Record<string, { views: ViewDescriptor[]; shown?: string }>
}
const stores = vi.hoisted(() => ({
  byHost: {} as Record<string, unknown>,
  listeners: new Set<() => void>(),
  api: (_host: string): unknown => null,
}))
vi.mock('../src/workspace/workspace', async () => {
  const { useHostId } = await import('../src/workspace/HostProvider')
  const useWorkspace = () => {
    const host = useHostId()
    useSyncExternalStore(
      (listener) => {
        stores.listeners.add(listener)
        return () => void stores.listeners.delete(listener)
      },
      () => stores.byHost[host],
    )
    return stores.api(host)
  }
  const runtime = {
    on: (channel: string, listener: Listener) => {
      const held = state.listeners.get(channel) ?? new Set()
      state.listeners.set(channel, held.add(listener))
      return () => void held.delete(listener)
    },
  }
  return {
    useWorkspace,
    useWorkspaceTask: () => undefined,
    useHostRuntime: () => runtime,
    onHostEvent: () => () => {},
  }
})
vi.mock('../src/settings/AppSettings', () => ({ useAppSettings: () => ({ preferences: {} }) }))
vi.mock('../src/deviceStorage', () => ({
  deviceStorage: { getItem: () => null, setItem() {}, removeItem() {}, subscribe: () => () => {} },
}))
import { BrowserView } from '../src/views/BrowserView'
import { NEW_TAB, openBrowser } from '../src/views/browserPane'
import { requestBrowserNavigation } from '../src/views/browserNavigation'
import { hostReachable } from '../src/workspace/computers'
import { HostProvider } from '../src/workspace/HostProvider'
import { PanelPlusMenu } from '../src/workspace/PanelPlusMenu'
import { usePlaces } from '../src/workspace/panelPlaces'
import { StartList } from '../src/workspace/StartList'
import { useWorkspace } from '../src/workspace/workspace'
import { workspaceOfTask, type ViewInput } from '../src/workspace/workspaceModel'

stores.api = (host) => {
  const read = () => (stores.byHost[host] ??= { tasks: [], taskUi: {} }) as Store
  const save = (id: string, ui: Store['taskUi'][string]) => {
    stores.byHost[host] = { ...read(), taskUi: { ...read().taskUi, [id]: ui } }
    stores.listeners.forEach((listener) => listener())
  }
  const workspaceOf = (id: string) => {
    const task = read().tasks.find((entry) => entry.id === id)
    return task ? workspaceOfTask(task) : id
  }
  return {
    taskUi: read().taskUi,
    bindings: {},
    workspaceOf,
    activateView: (id: string, shown: string) => save(workspaceOf(id), { ...read().taskUi[workspaceOf(id)]!, shown }),
    openView: (id: string, view: ViewInput) => {
      const views = read().taskUi[workspaceOf(id)]?.views ?? []
      const held = views.find((entry) => entry.kind === view.kind)
      const opened = held ?? ({ ...view, id: `${host}:${workspaceOf(id)}:${view.kind}` } as ViewDescriptor)
      if (view.kind === 'browser' && view.url && !view.tabId) requestBrowserNavigation(opened.id, id, view.url)
      save(workspaceOf(id), { views: held ? views : [...views, opened], shown: opened.id })
    },
  }
}

interface PaneProps {
  taskId: string
  sessionId?: string
  threads?: boolean
  chat?: boolean
}
/** A panel as `TaskPane` has it: its + menu, its start list and the browser once opened. */
function Pane({ taskId, sessionId, threads = false, chat = false }: PaneProps) {
  const ws = useWorkspace()
  const places = usePlaces({ taskId, sessionId, threads, chat, has: new Set() })
  const open = (place: string) => {
    if (place === 'browser') openBrowser(ws, taskId, NEW_TAB)
  }
  const views = ws.taskUi[ws.workspaceOf(taskId)]?.views ?? []
  const terminals = { terminalPlaces: [{ key: 'own' } as never], onOpenTerminal() {} }
  return createElement(
    'section',
    { 'aria-label': taskId },
    createElement(PanelPlusMenu, {
      taskId,
      sessionId,
      places,
      onOpenPlace: open,
      onOpenUrl: (url: string) => ws.openView(taskId, { kind: 'browser', url }),
      onOpenFile() {},
      ...terminals,
    }),
    createElement(StartList, { places, onOpen: open, ...terminals }),
    views.map((view) =>
      view.kind === 'browser' ? createElement(BrowserView, { key: view.id, taskId, view, visible: true }) : null,
    ),
  )
}
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } })
const draw = (...panes: ({ host: string } & PaneProps)[]) =>
  createElement(
    QueryClientProvider,
    { client: client() },
    panes.map(({ host, ...pane }) =>
      createElement(HostProvider, {
        key: `${host}:${pane.taskId}`,
        hostId: host,
        children: createElement(Pane, pane),
      }),
    ),
  )
const pane = (taskId: string) => within(screen.getByRole('region', { name: taskId }))
/** The names in a panel's start list, without its + button and what a browser draws. */
const listed = (taskId: string) =>
  pane(taskId)
    .queryAllByRole('button')
    .map((button) => button.textContent ?? '')
const inMenu = async (taskId: string, query = '') => {
  fireEvent.click(pane(taskId).getByRole('button', { name: 'Open tab' }))
  const field = await screen.findByPlaceholderText('Search files or enter a URL')
  if (query) fireEvent.change(field, { target: { value: query } })
  return screen.getAllByRole('option')
}
const setHosts = (statuses: Record<string, ComputerStatus>) =>
  act(async () => {
    emit('computers:changed', {
      current: 'local',
      scope: null,
      computers: [
        { id: 'local', name: 'This host', local: true, status: 'connected' },
        ...Object.entries(statuses).map(([id, status]) => ({ id, name: `${id} name`, local: false, status })),
      ],
    })
  })
const granted = { permissions: { browser: { until: null } }, pending: [], blocked: [] }
/** What each host answers; a test replaces one method of one host. */
let answers: Record<string, (args: unknown[], host: string) => unknown>
const tabs = new Map<string, { id: string; url: string; title: string }[]>()

// The list of hosts is followed from its first reader on.
beforeAll(() => void hostReachable('local', 0))
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.getAnimations = () => []
  state.calls = []
  stores.byHost = {}
  tabs.clear()
  answers = {
    'computers.list': () => new Promise(() => {}),
    'background.status': () => ({ access: 'owner' }),
    'device.permissions': () => granted,
    'files.all': () => [],
    'servers.list': () => [],
    'hostBrowser.status': (_args, host) => ({ available: true, engine: 'auto', selected: host !== 'local' }),
    'hostBrowser.list': ([taskId], host) => tabs.get(`${host}:${taskId}`) ?? [],
    'hostBrowser.nextFrame': () => new Promise(() => {}),
    'hostBrowser.open': ([taskId, url], host) => {
      const tab = { id: `${host}-${String(taskId)}-tab`, url: String(url), title: `${host} page`, generation: 1 }
      tabs.set(`${host}:${String(taskId)}`, [tab])
      return { tab }
    },
  }
  state.call = (host, method, args) => answers[method]?.(args, host) ?? null
})
afterEach(async () => {
  cleanup()
  await setHosts({})
  vi.unstubAllGlobals()
})

const PROJECT = { id: 'project', projectId: NO_PROJECT, workspaceId: null }
const LOOSE = { id: 'loose', projectId: NO_PROJECT, workspaceId: null }
const THREAD = { id: 'thread', projectId: 'garden', workspaceId: null }

it.each([
  ['a project with a conversation', { taskId: 'project', sessionId: 's', threads: true, chat: true }],
  ['a project before its first message, with no repository', { taskId: 'project', chat: true }],
  ['a thread', { taskId: 'thread', sessionId: 's' }],
  ['a thread without a repository', { taskId: 'loose', sessionId: 's' }],
  ['a repository before its first thread', { taskId: 'project:garden' }],
])('lists the other host’s Browser for %s, as its own, in the menu and the start list', async (_name, props) => {
  await setHosts({ mini: 'connected' })
  stores.byHost.mini = { tasks: [PROJECT, LOOSE, THREAD], taskUi: {} }
  const { rerender } = render(draw({ host: 'local', ...props }))
  const own = listed(props.taskId)
  rerender(draw({ host: 'mini', ...props }))
  await act(async () => {})
  expect(listed(props.taskId)).toEqual(own)
  expect(own.some((name) => name.startsWith('Browser'))).toBe(true)
  fireEvent.click((await inMenu(props.taskId)).find((row) => row.textContent!.startsWith('Browser'))!)
  expect(await pane(props.taskId).findByText('On mini name')).toBeTruthy()
  const lists = state.calls.filter(({ method }) => method === 'hostBrowser.list')
  expect(new Set(lists.map(({ host, args }) => `${host} ${String(args[0])}`))).toEqual(
    new Set([`mini ${props.taskId}`]),
  )
})

it('goes to that host for an address typed in the menu, and says so when its browser is not ready', async () => {
  await setHosts({ mini: 'connected' })
  const reason = 'The browser is being set up on this host for the first time. Try again in a minute.'
  const open = answers['hostBrowser.open']!
  answers['hostBrowser.open'] = () => Promise.reject(new Error(reason))
  render(draw({ host: 'mini', taskId: 'thread', sessionId: 's' }))
  fireEvent.click((await inMenu('thread', 'localhost:5173'))[0]!)
  expect(await screen.findByText(reason)).toBeTruthy()
  // The next looks at the tabs leave the message and the address alone.
  await act(() => new Promise((done) => setTimeout(done, 900)))
  expect(screen.getByText(reason)).toBeTruthy()
  expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('http://localhost:5173')
  answers['hostBrowser.open'] = open
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(tabs.get('mini:thread')?.[0]?.url).toBe('http://localhost:5173'))
  await waitFor(() => expect(screen.queryByText(reason)).toBeNull())
})

it('offers to set the browser up where that did not finish', async () => {
  await setHosts({ mini: 'connected' })
  const reason = 'Chromium installation did not finish. Check host storage and network access, then retry Setup.'
  answers['hostBrowser.open'] = () => Promise.reject(new Error(reason))
  render(draw({ host: 'mini', taskId: 'thread', sessionId: 's' }))
  fireEvent.click((await inMenu('thread', 'https://a.test'))[0]!)
  expect(await screen.findByText(reason)).toBeTruthy()
  const opens = () => state.calls.filter(({ method }) => method === 'hostBrowser.open').length
  expect(opens()).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: 'Set up' }))
  await waitFor(() => expect(opens()).toBe(2))
})

it('stays listed while the host is offline, says so with Try again, and opens once it is back', async () => {
  await setHosts({ mini: 'offline' })
  render(draw({ host: 'mini', taskId: 'thread', sessionId: 's' }))
  fireEvent.click((await inMenu('thread')).find((row) => row.textContent!.startsWith('Browser'))!)
  expect(await screen.findByText('mini name is offline')).toBeTruthy()
  expect(screen.queryByText('Loading…')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(state.calls).toContainEqual({ host: 'local', method: 'computers.retry', args: ['mini'] })
  await setHosts({ mini: 'connecting' })
  expect(screen.getByText('Reconnecting to mini name…')).toBeTruthy()
  expect(listed('thread').some((name) => name.startsWith('Browser'))).toBe(true)
  expect(state.calls.some(({ method }) => method === 'hostBrowser.list')).toBe(false)
  await setHosts({ mini: 'connected' })
  expect(await screen.findByText('Type an address or search')).toBeTruthy()
  expect(screen.queryByText('Reconnecting to mini name…')).toBeNull()
})

it.each([
  ['has no browser to view', 'Unknown method hostBrowser.list'],
  ['knows no browser of a repository’s panel', 'Unknown thread project:garden'],
])('says a host that %s needs an update', async (_name, refusal) => {
  await setHosts({ mini: 'connected' })
  answers['hostBrowser.list'] = () => Promise.reject(new Error(refusal))
  render(draw({ host: 'mini', taskId: 'project:garden' }))
  fireEvent.click((await inMenu('project:garden')).find((row) => row.textContent!.startsWith('Browser'))!)
  expect(await screen.findByText(/older Ramu/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Update' })).toBeTruthy()
  expect(screen.queryByText('Loading…')).toBeNull()
})

it('is left out, with typed addresses, for a view-only device and one without the browser permission', async () => {
  await setHosts({ viewed: 'connected', closed: 'connected' })
  answers['background.status'] = (_args, host) => ({ access: host === 'viewed' ? 'viewer' : 'owner' })
  answers['device.permissions'] = (_args, host) =>
    host === 'closed' ? { ...granted, permissions: { browser: null } } : granted
  render(draw({ host: 'viewed', taskId: 'viewed' }, { host: 'closed', taskId: 'closed', sessionId: 's' }))
  for (const taskId of ['viewed', 'closed'])
    await waitFor(() => expect(listed(taskId).some((name) => name.startsWith('Browser'))).toBe(false))
  // What the other permissions allow stays.
  expect(listed('closed').some((name) => name.startsWith('Files'))).toBe(true)
  fireEvent.click(pane('closed').getByRole('button', { name: 'Open tab' }))
  fireEvent.change(await screen.findByPlaceholderText('Search files or enter a URL'), {
    target: { value: 'https://a.test' },
  })
  expect(screen.queryByText('Open in browser')).toBeNull()
  // The host allows it later, and it comes without reopening anything.
  answers['device.permissions'] = () => granted
  await act(async () => emit('device:permissions', {}))
  await waitFor(() => expect(screen.getByText('Open in browser')).toBeTruthy())
})

it('asks for the permission when a browser already open is refused it', async () => {
  await setHosts({ mini: 'connected' })
  answers['hostBrowser.list'] = () => Promise.reject(new Error(permissionRefusal('browser')))
  stores.byHost.mini = { tasks: [], taskUi: { thread: { views: [{ kind: 'browser', id: 'v' }] } } }
  render(draw({ host: 'mini', taskId: 'thread' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Request access' }))
  expect(state.calls).toContainEqual({ host: 'mini', method: 'device.requestPermission', args: ['browser'] })
})

it('keeps a project’s and its thread’s browsers apart, each on its own host', async () => {
  await setHosts({ mini: 'connected', studio: 'connected' })
  stores.byHost.mini = { tasks: [PROJECT], taskUi: {} }
  stores.byHost.studio = { tasks: [THREAD, LOOSE], taskUi: {} }
  tabs.set('mini:project', [{ id: 'p', url: 'https://project.test/', title: 'Project page' }])
  tabs.set('studio:thread', [{ id: 't', url: 'https://thread.test/', title: 'Thread page' }])
  tabs.set('studio:loose', [{ id: 'l', url: 'https://loose.test/', title: 'Loose page' }])
  const project = { host: 'mini', taskId: 'project', sessionId: 's', threads: true, chat: true }
  const { rerender } = render(draw(project, { host: 'studio', taskId: 'thread', sessionId: 's' }))
  const address = (taskId: string) => (pane(taskId).getByLabelText('Address') as HTMLInputElement).value
  fireEvent.click((await inMenu('thread')).find((row) => row.textContent!.startsWith('Browser'))!)
  await waitFor(() => expect(address('thread')).toBe('https://thread.test/'))
  expect(pane('thread').getByText('On studio name')).toBeTruthy()
  expect(pane('project').queryByLabelText('Address')).toBeNull()

  act(() => openBrowser(stores.api('mini') as never, 'project', { id: 'p', url: 'https://project.test/' }))
  await waitFor(() => expect(address('project')).toBe('https://project.test/'))
  expect(pane('project').getByText('On mini name')).toBeTruthy()

  // A new tab opens in the pane it was asked in, on that pane's host, and leaves the other one as it was.
  act(() => openBrowser(stores.api('mini') as never, 'project', NEW_TAB))
  expect(await pane('project').findByText('Type an address or search')).toBeTruthy()
  expect(address('project')).toBe('')
  expect(address('thread')).toBe('https://thread.test/')
  act(() => openBrowser(stores.api('mini') as never, 'project', { id: 'p', url: 'https://project.test/' }))
  await waitFor(() => expect(address('project')).toBe('https://project.test/'))

  // Another thread takes the thread's place, then the first comes back: each shows its own host's tabs.
  act(() => openBrowser(stores.api('studio') as never, 'loose', { id: 'l', url: 'https://loose.test/' }))
  rerender(draw(project, { host: 'studio', taskId: 'loose', sessionId: 's' }))
  await waitFor(() => expect(address('loose')).toBe('https://loose.test/'))
  expect(address('project')).toBe('https://project.test/')
  rerender(draw(project, { host: 'studio', taskId: 'thread', sessionId: 's' }))
  await waitFor(() => expect(address('thread')).toBe('https://thread.test/'))
  expect(
    state.calls.filter(
      ({ host, method, args }) => method === 'hostBrowser.list' && (host === 'mini') !== (args[0] === 'project'),
    ),
  ).toEqual([])
})
