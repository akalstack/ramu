import { createElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

type Action = { key?: string; label?: ReactNode; disabled?: boolean; onSelect?: () => void }
const state = vi.hoisted(() => ({ actions: [] as Action[], calls: [] as unknown[][], activeHost: 'remote' }))
vi.mock('../src/sidebar/projects/ProjectHoverCard', () => ({ ProjectHoverCard: () => null }))
vi.mock('../src/composer/outbox', () => ({ useWaitingMessages: () => null }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({
    id: 'remote',
    status: 'connected',
    invoke: async (...args: unknown[]) => {
      state.calls.push(args)
    },
  }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: state.activeHost, select() {} }),
}))
vi.mock('../src/workspace/workspace', () => {
  const store = {
    tasks: [],
    workspaces: [],
    bindings: {},
    projectOf: () => undefined,
    ui: { openTaskIds: [], activeTaskId: null },
    unread: new Set(),
    refresh: async () => {},
  }
  return {
    useRowStore: () => store,
    useRowSelect: (select: (value: typeof store) => unknown) => select(store),
    useRowStoreReader: () => () => store,
  }
})
vi.mock('../src/models/LoginPicker', () => ({ LoginPicker: () => null }))
vi.mock('../src/models/ModelSets', () => ({
  useModelSets: () => ({ initialSettings: { provider: 'codex', model: 'chosen' } }),
  useInitialSettingsReader: () => () => ({ provider: 'codex', model: 'chosen' }),
}))
vi.mock('../src/sidebar/projects/ThreadSelectionBar', () => ({ useBulkActionsContext: () => null }))
vi.mock('../src/sidebar/projects/threadSelection', () => ({
  threadSelection: { toggle: vi.fn(), range: vi.fn(), clear: vi.fn() },
  useThreadSelection: () => new Set<string>(),
}))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/Menu', () => ({
  Dialog: () => null,
  useContextMenu: (_name: string, actions: () => Action[]) => {
    state.actions = actions()
    return { onContextMenu() {}, onKeyDown() {}, menu: null }
  },
}))
vi.mock('../src/components/desktop-button', () => ({ Button: () => null }))
vi.mock('../src/components/ui/checkbox', () => ({ Checkbox: () => null }))
vi.mock('../src/sidebar/projects/InlineEdit', () => ({ InlineEdit: () => null }))
vi.mock('../src/sidebar/projects/TaskStateIcon', () => ({
  useStateIconIsPullRequest: () => false,
  TaskEnd: ({ children }: { children: unknown }) => children,
}))
vi.mock('../src/FadeText', () => ({ FadeText: ({ text }: { text: string }) => text }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/chat/Notifications', () => ({ notifyError() {} }))
vi.mock('../src/ipc', () => ({ copyText: async () => {} }))
import { TaskRow } from '../src/sidebar/projects/TaskRow'

const task: Task = {
  id: 'task',
  projectId: 'project',
  title: 'User title',
  mode: 'current',
  workspaceId: null,
  status: 'idle',
  createdAt: 1,
  pinnedAt: null,
  lastActiveAt: 1,
}
beforeEach(() => {
  state.actions = []
  state.calls = []
  state.activeHost = 'remote'
})
const keys = () => state.actions.flatMap((item) => (item.key ? [item.key] : []))

it('shows pending title work with an accessible label, and keeps Rename… available while it runs', () => {
  const markup = renderToStaticMarkup(createElement(TaskRow, { task: { ...task, titleGenerationState: 'pending' } }))
  expect(markup).toContain('aria-label="Naming thread"')
  const rename = state.actions.find((item) => item.key === 'rename')
  expect(renderToStaticMarkup(createElement('span', null, rename?.label))).toContain('Rename…')
  expect(rename?.disabled).not.toBe(true)
})

it('leads a chat row in Chats with the chat mark, and no thread row', async () => {
  const { IN_APP_CHAT_ID } = await import('@ramu/shared/chat/conversations')
  const chat: Task = { ...task, projectId: 'no-project', channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } }
  const draw = (props: Parameters<typeof TaskRow>[0]) => renderToStaticMarkup(createElement(TaskRow, props))
  expect(draw({ task: chat, wide: true, inChats: true })).toContain('aria-label="Project"')
  expect(draw({ task, wide: true })).not.toContain('aria-label="Project"')
})

it('names a thread with AI from the Rename dialog only, not from its own menu item', () => {
  renderToStaticMarkup(createElement(TaskRow, { task: { ...task, titleGenerationState: 'failed' } }))
  expect(keys()).toContain('rename')
  expect(keys()).not.toContain('rename-ai')
})

it('draws the shared menu, for a chat and for a thread', async () => {
  const { threadMenu, threadMenuFacts } = await import('@ramu/shared/chat/threadMenu')
  const { IN_APP_CHAT_ID } = await import('@ramu/shared/chat/conversations')
  const chat: Task = { ...task, projectId: 'no-project', channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } }
  for (const shown of [chat, task]) {
    renderToStaticMarkup(createElement(TaskRow, { task: shown }))
    const drawn = state.actions
      .filter((item) => item.label !== undefined)
      .map((item) =>
        renderToStaticMarkup(createElement('span', null, item.label))
          .replace(/<[^>]+>/g, '')
          .trim(),
      )
    const model = threadMenu(threadMenuFacts(shown, { viewOnly: false }), {
      toolCalls: shown === chat ? 'hidden' : 'shown',
      started: false,
      hosts: [],
    })
      .flat()
      // The desktop shows a project's threads and files beside its details.
      .flatMap((item) => (item.action === 'details' ? [item.label, 'Threads', 'Files'] : [item.label]))
    expect(drawn).toEqual(model)
  }
})
