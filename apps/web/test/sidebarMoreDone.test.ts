import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { doneBase, doneThreadsIn, type DoneBase, type DoneFilter } from '@ramu/shared/donePages'
import { doneOrder, listedThreads, olderDoneThreads, RECENT_DONE, type DoneCursor } from '@ramu/shared/doneThreads'
import type { Task } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../src/dataQueries'
import { mountFake } from './fakeDom'

interface Store {
  unread: Set<string>
  tasks: Task[]
  heldDone: DoneBase
  readDone(cursor: DoneCursor, limit: number, filter: DoneFilter): Promise<unknown>
}
const PROJECTS = [
  { id: 'p', name: 'Website' },
  { id: 'q', name: 'Shop' },
]
const state = vi.hoisted(() => ({
  hosts: {} as Record<string, { store: Store; all: Task[] }>,
  filters: { show: 'all', project: null as string | null, host: null, identity: null },
  sort: 'auto',
  selected: null as string | null,
  kept: new Map<string, string>(),
  listeners: new Set<(key: string) => void>(),
  press: new Map<string, () => void>(),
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
// Every button as its words, marked where it holds the thread on screen; pressed by name.
const words = (children: ReactNode): string =>
  Array.isArray(children)
    ? children.map(words).join('')
    : typeof children === 'string' || typeof children === 'number'
      ? String(children)
      : children && typeof children === 'object' && 'props' in children
        ? words((children.props as { children?: ReactNode }).children)
        : ''
vi.mock('@/components/desktop-button', () => ({
  Button: (props: Record<string, unknown> & { children?: ReactNode; onClick?: (event: unknown) => void }) => {
    const name = (props['aria-label'] as string | undefined) ?? words(props.children)
    if (props.onClick) state.press.set(name, () => props.onClick!({ detail: 0, stopPropagation() {} }))
    return createElement('span', null, `[${name}${props['aria-current'] ? '*' : ''}]`)
  },
}))
vi.mock('../src/sidebar/threadFilters', () => ({
  setThreadFilters() {},
  useThreadFilters: () => state.filters,
}))
vi.mock('../src/commands', () => ({ formatKeys: String }))
vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({ inAppChat: true, channels: [] }) }))
vi.mock('../src/work/hostThreads', () => ({
  useHostThreads: () =>
    Object.entries(state.hosts).map(([host, { store }]) => ({ host, store, projects: PROJECTS, tasks: store.tasks })),
}))
vi.mock('../src/workspace/workspace', () => ({
  HostScope: ({ children }: { children: ReactNode }) => children,
  useWorkspace: () => ({ ui: { activeTaskId: state.selected }, composing: null }),
  onHostEvent: () => () => {},
}))
vi.mock('@ramu/shared/sections', async (original) => ({
  ...(await original<typeof import('@ramu/shared/sections')>()),
  showsThread: () => true,
}))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/workspace/HostSelection', () => ({ useHostSelection: () => ({ select() {} }) }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => ({ computers: [] }) }))
vi.mock('../src/workspace/identities', () => ({ useHostsIdentities: () => [] }))
vi.mock('../src/sidebar/projects/TaskRow', () => ({
  TaskRow: ({ task }: { task: Task }) => createElement('span', null, `<${task.id}>`),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/navigation/RowGlide', () => ({
  RowGlide: ({ children }: { children: ReactNode }) => children,
  useFoldRows: () => (change: () => void) => change(),
}))
vi.mock('../src/navigation/threadSort', () => ({ useThreadSort: () => [state.sort, () => {}] }))
vi.mock('../src/composer/WaitingThreads', () => ({
  SendingRows: () => null,
  noteStartFailed: () => {},
  PendingThreadsSection: () => null,
  SendingThreadRow: () => null,
}))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), invokerFor: () => vi.fn(), invokeOn: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('@/components/search-field', () => ({ LIST_FILTER_INPUT: '', SearchField: () => null }))
vi.mock('@/components/status-glyph', () => ({ StatusGlyph: () => null }))

const { SidebarThreads } = await import('../src/navigation/SidebarThreads')

const client = new QueryClient()
for (const host of ['a', 'b'])
  client.setQueryData(ipcQueryKeyOn(host, 'channels.list'), { channels: [], canAdminister: true, inAppChat: true })
let dom: ReturnType<typeof mountFake> | null = null
const draw = () =>
  dom!.render(
    createElement(QueryClientProvider, { client }, createElement(SidebarThreads, { onNewThread() {}, onNewChat() {} })),
  )

/** A linked computer with its done threads, of which the window holds only what the host's list carries. */
function host(name: string, count: number, doneAt: (index: number) => number) {
  const all = Array.from(
    { length: count },
    (_, index) =>
      ({
        id: `${name}${index}`,
        projectId: index % 3 ? 'p' : 'q',
        title: `${name}${index}`,
        status: 'idle',
        executionState: 'idle',
        mode: 'current',
        createdAt: 1,
        // Read or written in since it was done, which moves nothing.
        lastActiveAt: (index * 7919) % 1000,
        pinnedAt: null,
        position: index % 5 ? null : index,
        doneAt: doneAt(index),
      }) as Task,
  )
  const tasks = listedThreads(all, { recentDone: RECENT_DONE, keep: [`${name}${count - 1}`] })
  const store: Store = {
    unread: new Set(),
    tasks,
    heldDone: doneBase(tasks),
    readDone: async (cursor, limit, filter) => {
      const names = (id: string) => PROJECTS.find((project) => project.id === id)?.name
      const { page, remaining } = olderDoneThreads(doneThreadsIn(all, filter, names), cursor, limit)
      const { store } = state.hosts[name]!
      const held = new Set(store.tasks.map((task) => task.id))
      const tasks = [...store.tasks, ...page.filter((task) => !held.has(task.id))]
      if (page.length) state.hosts[name]!.store = { ...store, tasks }
      return { tasks: page, remaining }
    },
  }
  state.hosts[name] = { store, all }
}
const shown = () => [...dom!.text().matchAll(/<(\w+)>/g)].map(([, id]) => id!)
const label = () => /\[(\d+) more done\]/.exec(dom!.text())?.[1]
const settle = async () => {
  for (let turn = 0; turn < 12; turn++) {
    await dom!.update(async () => {})
    draw()
  }
}

afterEach(() => {
  dom?.unmount()
  dom = null
  state.hosts = {}
  state.kept.clear()
  state.press.clear()
  state.filters.project = null
  state.sort = 'auto'
  vi.useRealTimers()
})

it.each([
  ['every thread', null, 'auto'],
  ['one project', 'Website', 'auto'],
  ['the person’s own order', null, 'manual'],
])(
  'adds the next newest done threads of two hosts below the last row on every press: %s',
  async (_name, project, sort) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    state.filters.project = project
    state.sort = sort
    host('a', 90, (index) => 100_000 - index * 10)
    host('b', 47, (index) => 99_995 - index * 37)
    const truth = Object.values(state.hosts)
      .flatMap(({ all }) => all)
      .filter((task) => !project || task.projectId === 'p')
      .sort(doneOrder)
      .map((task) => task.id)
    dom = mountFake()
    draw()
    await settle()
    expect(dom.text()).toContain(`[${truth.length} done]`)
    expect(shown()).toEqual([])
    dom.update(() => state.press.get(`${truth.length} done`)!())
    await settle()
    expect(shown()).toEqual(truth.slice(0, 10))
    let presses = 0
    while (label()) {
      const before = shown()
      const left = Number(label())
      expect(left).toBe(truth.length - before.length)
      vi.advanceTimersByTime(1000)
      dom.update(() => state.press.get(`${left} more done`)!())
      await settle()
      expect(shown()).toEqual(truth.slice(0, before.length + (left === 11 ? 11 : 10)))
      expect(++presses).toBeLessThan(20)
    }
    expect(shown()).toEqual(truth)
    expect(presses).toBeGreaterThan(5)
  },
)
