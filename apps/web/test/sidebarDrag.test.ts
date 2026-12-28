// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../src/dataQueries'

// The real sidebar, its real rows and the real drag; only the hosts behind them are stand-ins, which keep what a drag
// saves as the service does.
const state = vi.hoisted(() => ({
  hosts: {} as Record<string, unknown[]>,
  kept: new Map<string, string>(),
  listeners: new Set<(key: string) => void>(),
  opened: [] as string[],
  saved: [] as string[],
  redraw: () => {},
}))
vi.mock('../src/deviceStorage', () => {
  const changed = (key: string) => state.listeners.forEach((listener) => listener(key))
  return {
    deviceStorage: {
      getItem: (key: string) => state.kept.get(key) ?? null,
      setItem: (key: string, value: string) => (state.kept.set(key, value), changed(key)),
      removeItem: (key: string) => (state.kept.delete(key), changed(key)),
      subscribe: (listener: (key: string) => void) => {
        state.listeners.add(listener)
        return () => state.listeners.delete(listener)
      },
    },
  }
})
const storeOf = (host: string) => ({
  tasks: state.hosts[host] as Task[],
  workspaces: [],
  bindings: {},
  unread: new Set<string>(),
  ui: { activeTaskId: null, openTaskIds: [] },
  composing: null,
  heldDone: { total: 0 },
  readDone: async () => ({ threads: [], total: 0 }),
  changeThread: async (id: string, patch: Partial<Task>, call: () => Promise<unknown>) => {
    state.hosts[host] = (state.hosts[host] as Task[]).map((task) => (task.id === id ? { ...task, ...patch } : task))
    state.redraw()
    await call()
  },
})
vi.mock('../src/work/hostThreads', () => ({
  useHostThreads: () =>
    Object.keys(state.hosts).map((host) => ({
      host,
      store: storeOf(host),
      projects: [],
      tasks: state.hosts[host],
    })),
}))
vi.mock('../src/work/doneList', () => ({
  useDoneList: () => ({ part: { rows: [], total: 0, exact: true, line: null }, missing: [], more() {} }),
}))
vi.mock('../src/workspace/workspace', () => ({
  HostScope: ({ children }: { children: ReactNode }) => children,
  useWorkspace: () => ({ ui: { activeTaskId: null }, composing: null }),
  useRowSelect: (select: (store: unknown) => unknown) => select(storeOf('a')),
  useRowStoreReader: () => () => storeOf('a'),
  onHostEvent: () => () => {},
}))
vi.mock('../src/navigation/openThread', () => ({ openThread: (_ws: unknown, id: string) => state.opened.push(id) }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'a', status: 'connected', isLocal: true, invoke: async () => null }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({
    activeHost: 'a',
    select: (_: string, at: { taskId: string }) => state.opened.push(at.taskId),
  }),
}))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/workspace/identities', () => ({ useHostsIdentities: () => [] }))
vi.mock('../src/workspace/threadMenu', () => ({ useThreadMenu: () => ({ actions: {}, entries: [], naming: false }) }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/composer/outbox', () => ({ useWaitingMessages: () => null }))
vi.mock('../src/composer/WaitingThreads', () => ({
  SendingRows: () => null,
  noteStartFailed: () => {},
  PendingThreadsSection: () => null,
  SendingThreadRow: () => null,
}))
vi.mock('../src/git/hostQuery', () => ({
  queryInvokerFor: () => async () => ({ channels: [], canAdminister: true, inAppChat: true }),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
  useBulkActionsContext: () => null,
}))
vi.mock('../src/sidebar/projects/ThreadHoverCard', () => ({ ThreadHoverCard: () => null }))
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('../src/sidebar/projects/AgentStack', () => ({ AgentStack: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({
  invoke: async () => null,
  invokeOn: async () => null,
  invokerFor: (host: string) => async (method: string) => void state.saved.push(`${host} ${method}`),
  copyText() {},
}))
vi.mock('../src/commands', () => ({ formatKeys: String }))

const { SidebarThreads } = await import('../src/navigation/SidebarThreads')

const ROW = 40
const thread = (id: string, own: Partial<Task> = {}) =>
  ({
    id,
    projectId: 'p',
    title: id,
    status: 'idle',
    executionState: 'idle',
    lifecycle: { state: 'running', outcome: 'finished' },
    mode: 'current',
    createdAt: 1,
    lastActiveAt: 1,
    pinnedAt: null,
    doneAt: null,
    position: null,
    ...own,
  }) as Task
const project = (id: string, own: Partial<Task> = {}) =>
  thread(id, {
    projectId: 'no-project',
    channel: { id: 'ramu-chat', name: 'Ramu', inApp: true } as Task['channel'],
    ...own,
  })
const whatsApp = (id: string, own: Partial<Task> = {}) =>
  thread(id, { projectId: 'no-project', channel: { id: 'wa', name: 'WhatsApp' } as Task['channel'], ...own })

/** What takes a line of the list: a row, or a group's heading. */
const PLACES = '[data-task-row], [data-group-heading]'
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-task-row]')]
const order = () => rows().map((row) => row.dataset.taskId)
const row = (id: string) =>
  rows().find((entry) => entry.dataset.taskId === id) ??
  [...document.querySelectorAll<HTMLElement>('[data-group-heading]')].find((entry) => entry.textContent!.includes(id))!
/** The list as it reads: headings with their count, and rows. */
const lines = () =>
  [...document.querySelectorAll<HTMLElement>(PLACES)].map((entry) => entry.dataset.taskId ?? entry.textContent)
const sort = () => state.kept.get('ramu.thread-sort') ?? 'auto'

const draw = () => {
  const client = new QueryClient()
  for (const host of Object.keys(state.hosts))
    client.setQueryData(ipcQueryKeyOn(host, 'channels.list'), { channels: [], canAdminister: true, inAppChat: true })
  const list = () =>
    createElement(QueryClientProvider, { client }, createElement(SidebarThreads, { onNewThread() {}, onNewChat() {} }))
  const view = render(list())
  state.redraw = () => act(() => view.rerender(list()))
}

/** A real drag: press on the row's title, move by its rows' height, let go, with the click that ends it. */
async function drag(from: string, to: string, press: Element = row(from).querySelector('.task-title') ?? row(from)) {
  const at = (id: string) => row(id).getBoundingClientRect().top + ROW / 2
  const [start, end] = [at(from), at(to)]
  const send = async (type: string, target: EventTarget, y: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 20, clientY: y, button: 0 })
    Object.assign(event, { isPrimary: true, pointerId: 1 })
    await act(async () => {
      target.dispatchEvent(event)
      // The browser sends its click with the release, before anything else runs.
      if (type === 'pointerup') fireEvent.click(press)
      await new Promise((done) => setTimeout(done, 20))
    })
  }
  await send('pointerdown', press, start)
  await send('pointermove', document, start + Math.sign(end - start) * 8)
  await send('pointermove', document, end)
  const moving = document.querySelector('.cursor-grabbing') !== null
  await send('pointerup', document, end)
  return moving
}

beforeEach(() => {
  state.kept.clear()
  state.opened = []
  state.saved = []
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  // jsdom animates nothing; a row that glides to its new place is there at once.
  HTMLElement.prototype.animate ??= () => ({ addEventListener() {}, cancel() {} }) as unknown as Animation
  // Rows stand one under another, as laid out; jsdom has no layout of its own.
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const inside = this.matches(PLACES) ? this : this.querySelector<HTMLElement>(PLACES)
    const places = [...document.querySelectorAll<HTMLElement>(PLACES)]
    return new DOMRect(0, Math.max(0, places.indexOf(inside!)) * ROW, 300, ROW)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('moves a thread dragged by its row, saves the place and does not open it', async () => {
  state.kept.set('ramu.thread-sort', 'manual')
  state.hosts = {
    a: [thread('one', { position: 0 }), thread('two', { position: 1 }), thread('three', { position: 2 })],
  }
  draw()
  expect(await drag('three', 'one')).toBe(true)
  expect(order()).toEqual(['three', 'one', 'two'])
  expect(state.saved).toEqual(['a tasks.reorder'])
  // The click that ends the drag opens nothing.
  expect(state.opened).toEqual([])
  // New activity, or the list read again, moves nothing; nor does opening the window again.
  state.hosts.a = (state.hosts.a as Task[]).map((task) => (task.id === 'two' ? { ...task, lastActiveAt: 99 } : task))
  state.redraw()
  expect(order()).toEqual(['three', 'one', 'two'])
  cleanup()
  draw()
  expect(order()).toEqual(['three', 'one', 'two'])
  await new Promise((done) => setTimeout(done, 60))
  fireEvent.click(row('one'))
  await vi.waitFor(() => expect(state.opened).toEqual(['one']))
})

it('moves projects, a chat app’s conversations, pinned rows and the threads of several hosts', async () => {
  state.kept.set('ramu.thread-sort', 'manual')
  state.hosts = {
    a: [
      project('p1', { position: 0 }),
      project('p2', { position: 1 }),
      whatsApp('w1', { position: 2 }),
      whatsApp('w2', { position: 3 }),
      thread('pin1', { pinnedAt: 5, position: 4 }),
      thread('pin2', { pinnedAt: 6, position: 5 }),
      thread('mine', { position: 6 }),
    ],
    b: [thread('theirs', { position: 7 })],
  }
  draw()
  expect(order()).toEqual(['p1', 'p2', 'w1', 'w2', 'pin1', 'pin2', 'mine', 'theirs'])
  await drag('p2', 'p1')
  await drag('w2', 'w1')
  await drag('pin2', 'pin1')
  await drag('theirs', 'mine')
  expect(order()).toEqual(['p2', 'p1', 'w2', 'w1', 'pin2', 'pin1', 'theirs', 'mine'])
  expect(state.saved.at(-1)).toBe('b tasks.reorder')
})

it('takes a drag while Ramu sorts as the start of one’s own order, with every other row where it was', async () => {
  const busy = { status: 'running', executionState: 'running' } as Partial<Task>
  state.hosts = {
    // Places left from an earlier time of sorting by hand, which the list does not show now.
    a: [
      project('p1', { position: 9 }),
      project('p2', { position: 8 }),
      project('busy', busy),
      thread('one', { position: 3 }),
      thread('two', { position: 2 }),
      thread('three'),
    ],
  }
  draw()
  const before = order()
  expect(before.slice(0, 3)).toEqual(['busy', 'p1', 'p2'])
  await drag('three', 'one')
  expect(sort()).toBe('manual')
  expect(order()).toEqual([...before.slice(0, 3), 'three', 'one', 'two'])
})

it('leaves a row’s own buttons to click, and a filtered list alone', async () => {
  state.hosts = { a: [thread('one'), thread('two')] }
  draw()
  const button = row('two').querySelector('button')!
  expect(await drag('two', 'one', button)).toBe(false)
  fireEvent.change(document.querySelector('input')!, { target: { value: 'o' } })
  expect(await drag('two', 'one')).toBe(false)
  expect(order()).toEqual(['one', 'two'])
  expect(state.saved).toEqual([])
})

const work = { id: 'g1', name: 'Work', place: 0, at: 1 }
const home = { id: 'g2', name: 'Home', place: 1, at: 1 }

it('drags projects into, between and out of groups that span hosts', async () => {
  state.hosts = {
    a: [
      project('free', { group: null, lastActiveAt: 9 }),
      project('one', { group: work, lastActiveAt: 8 }),
      project('three', { group: home, lastActiveAt: 6 }),
    ],
    b: [project('two', { group: work, lastActiveAt: 7 })],
  }
  draw()
  expect(lines()).toEqual(['free', 'Work· 2', 'one', 'two', 'Home· 1', 'three'])
  await drag('free', 'Work')
  expect(lines()).toEqual(['Work· 3', 'free', 'one', 'two', 'Home· 1', 'three'])
  await drag('two', 'three')
  expect(lines()).toEqual(['Work· 2', 'free', 'one', 'Home· 2', 'two', 'three'])
  expect(state.saved).toEqual(['a tasks.group', 'b tasks.group'])
  // Ramu still sorts: moving a project to another group asks for no order of one's own.
  expect(sort()).toBe('auto')
  await drag('one', 'free')
  expect(lines()).toEqual(['Work· 2', 'one', 'free', 'Home· 2', 'two', 'three'])
})

it('drops a project where it is let go in one’s own order, in another group too', async () => {
  state.kept.set('ramu.thread-sort', 'manual')
  state.hosts = {
    a: [
      project('free', { group: null, position: 0 }),
      project('stays', { group: null, position: 1 }),
      project('one', { group: work, position: 2 }),
      project('two', { group: work, position: 3 }),
    ],
  }
  draw()
  await drag('free', 'two')
  expect(lines()).toEqual(['stays', 'Work· 3', 'one', 'two', 'free'])
  await drag('one', 'stays')
  expect(lines()).toEqual(['one', 'stays', 'Work· 2', 'two', 'free'])
})

it('moves a group by its heading, on every host that has some of it', async () => {
  state.hosts = {
    a: [project('one', { group: work }), project('two', { group: home })],
    b: [project('three', { group: home })],
  }
  draw()
  await drag('Home', 'Work')
  expect(lines()).toEqual(['Home· 2', 'two', 'three', 'Work· 1', 'one'])
  expect(state.saved.sort()).toEqual(['a tasks.group', 'b tasks.group'])
})

it('leaves a pinned project on top, and one on a host without groups where it was', async () => {
  state.hosts = {
    a: [project('pinned', { group: null, pinnedAt: 4 }), project('one', { group: work })],
    old: [project('older')],
  }
  draw()
  await drag('pinned', 'Work')
  await drag('older', 'Work')
  expect(lines()).toEqual(['pinned', 'older', 'Work· 1', 'one'])
  expect(state.saved).toEqual([])
})

it('looks inside folded groups while the list is filtered', () => {
  state.kept.set('ramu.project-group-folded:g1', '1')
  state.hosts = { a: [project('needle', { group: work }), project('other', { group: work })] }
  draw()
  expect(lines()).toEqual(['Work· 2'])
  fireEvent.change(document.querySelector('input')!, { target: { value: 'needle' } })
  expect(lines()).toEqual(['Work· 1', 'needle'])
})

it('offers Tidy up beside Projects once there are six', () => {
  const five = ['a1', 'a2', 'a3', 'a4', 'a5'].map((id) => project(id))
  state.hosts = { a: [...five, whatsApp('wa1')] }
  draw()
  expect(document.querySelector('[aria-label="Projects actions"]')).toBeNull()
  state.hosts = { a: [...five, project('a6')] }
  state.redraw()
  expect(document.querySelector('[aria-label="Projects actions"]')).not.toBeNull()
})
