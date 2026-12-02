import { beforeEach, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import type { Project, Task, WorktreeWorkspace } from '@ramu/shared/types'
import { WorktreeManager } from '../src/workspace/WorktreeManager'

interface TestNode {
  type?: unknown
  props?: Record<string, unknown> & { children?: unknown }
}
const state = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  refresh: vi.fn(async () => {}),
  closed: vi.fn(),
}))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => {
    const i = state.cursor++
    if (!(i in state.slots)) state.slots[i] = initial
    return [
      state.slots[i],
      (value: unknown) => {
        state.slots[i] = typeof value === 'function' ? value(state.slots[i]) : value
      },
    ]
  },
}))
vi.mock('../src/Menu', () => ({ Dialog: 'dialog', timeAgo: () => 'now' }))
vi.mock('../src/SearchInput', () => ({ SearchInput: 'search' }))
vi.mock('../src/i18n', () => ({ useLanguage() {}, t: (text: string) => text }))
vi.mock('../src/chat/DeleteThreadDialog', () => ({ DeleteThreadDialog: 'delete-thread' }))
vi.mock('../src/workspace/WorkspaceNameDialog', () => ({ WorkspaceNameDialog: 'rename-workspace' }))
vi.mock('../src/composer/useHostWriteAccess', () => ({
  useHostWriteAccess: () => ({ viewOnly: false, canWrite: () => true }),
}))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', status: 'connected', invoke: vi.fn() }),
}))
vi.mock('@/components/desktop-button', () => ({ Button: 'button' }))
const task = { id: 'thread', title: 'Fix it', mode: 'worktree', workspaceId: 'w1' } as Task
const worktree = { id: 'w1', projectId: 'p', name: 'fix-it', createdAt: 1 } as WorktreeWorkspace
const ws = { workspaces: [worktree], tasks: [task], refresh: state.refresh, openTask() {} }
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ws, worktreeCtx: (id: string) => `worktree:${id}` }))

function render() {
  state.cursor = 0
  return WorktreeManager({ project: { id: 'p', name: 'Ramu' } as Project, onClose: state.closed }) as ReactElement
}
function find(node: unknown, match: (node: TestNode) => boolean): TestNode | undefined {
  if (!node || typeof node !== 'object') return undefined
  const element = node as TestNode
  if (match(element)) return element
  for (const child of [element.props?.children].flat(Infinity)) {
    const result = find(child, match)
    if (result) return result
  }
}
const confirmIn = (node: unknown) => find(node, (element) => element.type === 'delete-thread')

beforeEach(() => {
  state.slots = []
  state.refresh.mockClear()
  state.closed.mockClear()
})

it('stacks the delete confirmation on the worktree list and keeps the list open once the thread is deleted', async () => {
  const remove = find(render(), (element) => element.props?.['aria-label'] === 'Remove {0}')
  ;(remove!.props!.onClick as () => void)()
  const manager = render()
  // Rendered inside the list dialog, the confirmation is nested in it rather than a second dialog beside it, so the
  // list cannot be closed under a delete that is still running.
  expect(manager.type).toBe('dialog')
  const confirm = confirmIn(manager)
  expect(confirm?.props).toMatchObject({ task })
  await (confirm!.props!.onDeleted as () => Promise<void>)()
  const after = render()
  expect(confirmIn(after)).toBeUndefined()
  expect(after.type).toBe('dialog')
  expect(state.refresh).toHaveBeenCalledOnce()
  expect(state.closed).not.toHaveBeenCalled()
})
