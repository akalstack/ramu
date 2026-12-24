import { createElement, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT, type Task } from '@ramu/shared/types'
import { ipcQueryKeyOn } from '../src/dataQueries'
import { mountFake } from './fakeDom'

const state = vi.hoisted(() => ({
  tasks: [] as unknown[],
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
  useThreadFilters: () => ({ show: 'all', project: null, host: null, identity: null }),
}))
vi.mock('../src/commands', () => ({ formatKeys: String }))
vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
vi.mock('../src/git/hostQuery', () => ({ queryInvokerFor: () => async () => ({ inAppChat: true, channels: [] }) }))
vi.mock('../src/work/hostThreads', () => ({
  useHostThreads: () => [
    { host: 'local', store: { unread: new Set(), tasks: state.tasks }, projects: [], tasks: state.tasks },
  ],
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
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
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
vi.mock('../src/navigation/threadSort', () => ({ useThreadSort: () => ['auto', () => {}] }))
vi.mock('../src/composer/WaitingThreads', () => ({ PendingThreadsSection: () => null, SendingThreadRow: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), invokerFor: () => vi.fn(), invokeOn: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('@/components/search-field', () => ({ LIST_FILTER_INPUT: '', SearchField: () => null }))
vi.mock('@/components/status-glyph', () => ({ StatusGlyph: () => null }))

const { SidebarThreads } = await import('../src/navigation/SidebarThreads')
const { arriveAt } = await import('../src/navigation/folds')

const thread = (id: string, own: Partial<Task> = {}) =>
  ({
    id,
    projectId: 'p',
    title: id,
    status: 'idle',
    executionState: 'idle',
    mode: 'current',
    createdAt: 1,
    lastActiveAt: 1,
    pinnedAt: null,
    doneAt: null,
    ...own,
  }) as Task

const client = new QueryClient()
client.setQueryData(ipcQueryKeyOn('local', 'channels.list'), { channels: [], canAdminister: true, inAppChat: true })
const sidebar = () =>
  createElement(QueryClientProvider, { client }, createElement(SidebarThreads, { onNewThread() {}, onNewChat() {} }))
let dom: ReturnType<typeof mountFake> | null = null
const start = () => {
  dom = mountFake()
  dom.render(sidebar())
}
/** The window closes and opens again: only what the device keeps is left. */
const restart = () => {
  dom?.unmount()
  state.press.clear()
  start()
}
const press = (name: string) => dom!.update(() => state.press.get(name)!())
const show = (tasks: Task[]) => {
  state.tasks = tasks
  dom!.render(sidebar())
}
/** The person goes to a thread, as every link, search result, shortcut and notification does. */
const goTo = (id: string) => {
  state.selected = id
  dom!.update(() => arriveAt(id))
  dom!.render(sidebar())
}
const text = () => dom!.text()

afterEach(() => {
  dom?.unmount()
  dom = null
  state.kept.clear()
  state.listeners.clear()
  state.selected = null
})

const done = (id: string, own: Partial<Task> = {}) => thread(id, { doneAt: 1, ...own })
const threads = [thread('open'), done('d1'), done('d2'), done('d3')]

it('closes Done in one click with the thread on screen inside, and says it is in there', () => {
  state.tasks = threads
  start()
  press('3 done')
  goTo('d2')
  expect(text()).toContain('[Hide done]<d1><d2><d3>')
  press('Hide done')
  expect(text()).not.toMatch(/<d\d>/)
  expect(text()).toContain('[3 done*]')
  // Another thread on screen, and the line is quiet again.
  goTo('open')
  expect(text()).toContain('[3 done]')
})

it('keeps a closed group closed through updates and a restart', () => {
  state.tasks = threads
  start()
  press('3 done')
  goTo('d2')
  press('Hide done')
  show([thread('open', { status: 'running' }), done('d1'), done('d2', { lastActiveAt: 9 }), done('d3'), done('d4')])
  expect(text()).toContain('[4 done*]')
  // The list is briefly empty while its host reconnects.
  show([])
  show([thread('open'), done('d2')])
  expect(text()).toContain('[1 done*]')
  show(threads)
  restart()
  expect(text()).not.toMatch(/<d\d>/)
  expect(text()).toContain('[3 done*]')
})

it('keeps an opened group open through updates and a restart', () => {
  state.tasks = threads
  start()
  press('3 done')
  show([...threads, done('d4')])
  restart()
  expect(text()).toContain('[Hide done]<d1><d2><d3><d4>')
})

it('opens a closed group once when the person goes to a thread inside', () => {
  state.tasks = threads
  start()
  press('3 done')
  press('Hide done')
  goTo('d3')
  expect(text()).toContain('[Hide done]<d1><d2><d3>')
  press('Hide done')
  show([...threads, done('d4')])
  expect(text()).toContain('[4 done*]')
  // Going there again, though it is on screen already, opens it again.
  goTo('d3')
  expect(text()).toContain('<d3>')
})

it('does not open a group a thread on screen moves into', () => {
  state.tasks = threads
  start()
  goTo('open')
  show([done('open'), ...threads.slice(1)])
  expect(text()).toContain('[4 done*]')
  expect(text()).not.toContain('<open>')
})

it('waits for a thread its host has not listed yet, then opens every fold above it, a folded chat and section too', () => {
  const chat = thread('chat', {
    projectId: NO_PROJECT,
    channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true },
    title: 'chat',
  })
  const own = (id: string) => done(id, { reportsTo: 'chat' })
  state.tasks = [chat, own('c1'), own('c2')]
  state.kept.set('ramu.chats-folded', '1')
  state.kept.set('ramu.chat-threads-folded:local:chat', '1')
  start()
  goTo('c3')
  expect(text()).not.toContain('<chat>')
  show([chat, own('c1'), own('c2'), own('c3')])
  expect(text()).toContain('<chat>[Hide done]<c1><c2><c3>')
  // Folded again, the section says where the thread is and stays so.
  press('Chats')
  show([chat, own('c1'), own('c2'), own('c3'), own('c4')])
  expect(text()).toContain('[Chats*]')
  expect(text()).not.toContain('<chat>')
})
