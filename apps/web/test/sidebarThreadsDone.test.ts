import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

// Two hosts, this computer and a linked one known only from its overview, as the sidebar lists them together.
const state = vi.hoisted(() => ({
  local: [] as unknown[],
  linked: [] as unknown[],
  selected: null as string | null,
}))
vi.mock('../src/sidebar/threadFilters', () => ({
  setThreadFilters() {},
  useThreadFilters: () => ({ show: 'all', project: null, host: null, identity: null }),
}))
vi.mock('../src/commands', () => ({ formatKeys: String }))
vi.mock('../src/navigation/openThread', () => ({ openThread: vi.fn() }))
vi.mock('../src/work/hostThreads', () => ({
  useHostThreads: () => [
    { host: 'local', store: { unread: new Set(), tasks: state.local }, projects: [], tasks: state.local },
    { host: 'linked', store: null, projects: [], tasks: state.linked },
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
  TaskRow: ({ task }: { task: Task }) => createElement('span', null, `row:${task.id};`),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({
  ThreadSelectionScope: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/navigation/SidebarChats', () => ({
  SidebarChats: () => null,
  useChatThreadsFolded: () => [false, () => {}],
  useInAppChatHosts: () => () => false,
}))
vi.mock('../src/navigation/SidebarThreadsSection', () => ({
  SidebarThreadsSection: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('../src/navigation/RowGlide', () => ({ RowGlide: ({ children }: { children: ReactNode }) => children }))
vi.mock('../src/navigation/threadSort', () => ({ useThreadSort: () => ['auto', () => {}] }))
vi.mock('../src/composer/WaitingThreads', () => ({ PendingThreadsSection: () => null, SendingThreadRow: () => null }))
vi.mock('../src/chat/Notifications', () => ({ notifyError: vi.fn() }))
vi.mock('../src/ipc', () => ({ invoke: vi.fn(), invokerFor: () => vi.fn(), invokeOn: vi.fn(), copyText: vi.fn() }))
vi.mock('../src/i18n', async (original) => ({
  ...(await original<typeof import('../src/i18n')>()),
  useLanguage: () => 'en',
}))
vi.mock('../src/Menu', () => ({ Menu: () => null }))
vi.mock('@/components/search-field', () => ({ SearchField: () => null }))

const { SidebarThreads } = await import('../src/navigation/SidebarThreads')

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
    ...own,
  }) as Task

const draw = (selected: string | null) => {
  state.selected = selected
  const html = renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(SidebarThreads, { onNewThread() {} }),
    ),
  )
  // What the list shows, in order: its thread rows and the done row's label.
  return html.match(/row:[a-z-]+|\d+ done/g)
}

it('keeps read idle threads of this and a linked host open, whichever row is selected', () => {
  state.local = [
    thread('idle', { lastActiveAt: 4 }),
    thread('marked', { doneAt: 3 }),
    thread('merged', {
      doneAt: 2,
      lifecycle: { state: 'delivered', delivered: { via: 'merged' } },
    }),
  ]
  state.linked = [thread('linked-idle', { lastActiveAt: 3 }), thread('linked-done', { doneAt: 1 })]
  const open = ['row:idle', 'row:linked-idle', '3 done']
  for (const selected of [null, 'idle', null, 'linked-idle', null]) expect(draw(selected)).toEqual(open)
})
