import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskUiState } from '@ramu/shared/types'

const saved = vi.hoisted(() => ({ target: vi.fn() }))
vi.mock('../src/workspace/panelTarget', () => ({ setSavedPanelTarget: saved.target }))
vi.mock('../src/workspace/HostProvider', () => ({ useHost: () => ({ id: 'local' }) }))
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: vi.fn(), WorkspaceStore: () => null }))
import { borrowedStore } from '../src/workspace/BorrowedCheckout'
import type { WorkspaceApi } from '../src/workspace/workspace'
import { viewKey } from '../src/workspace/workspaceModel'

const file = { kind: 'file', repoId: 'r', path: 'a.ts' } as const
const make = (taskUi: Record<string, TaskUiState> = {}) => {
  const ws = {
    taskUi,
    workspaceOf: (id: string) => (id === 'thread' ? 'project:p' : id),
    openView: vi.fn(),
    closeView: vi.fn(),
    closeViews: vi.fn(),
    activateView: vi.fn(),
    keepView: vi.fn(),
    renameFileViews: vi.fn(),
    setSidebar: vi.fn(),
  }
  return { ws, api: ws as unknown as WorkspaceApi }
}
const from = (api: WorkspaceApi, readOnly = false) =>
  borrowedStore(api, { hostId: 'local', owner: 'project:p', pane: 'chat', readOnly })

describe('a project browsed from a chat', () => {
  beforeEach(() => vi.clearAllMocks())

  it('opens its files, changes and conflicts beside the chat, naming whose they are', () => {
    const { ws, api } = make()
    for (const view of [
      file,
      { kind: 'diff', repoId: 'r', path: 'a.ts', staged: false } as const,
      { kind: 'git', repoId: 'r', title: 'Commit', oid: 'abc' } as const,
      { kind: 'conflict', repoId: 'r', path: 'a.ts' } as const,
    ]) {
      from(api).openView('project:p', view)
      expect(ws.openView).toHaveBeenLastCalledWith('chat', { ...view, taskId: 'project:p' })
      // The same path of two checkouts is two tabs.
      expect(viewKey({ ...view, taskId: 'project:p' })).not.toBe(viewKey(view))
    }
  })

  it('opens a running thread’s files to read only', () => {
    const { ws, api } = make()
    from(api, true).openView('project:p', file)
    expect(ws.openView).toHaveBeenCalledWith('chat', { ...file, taskId: 'project:p', readOnly: true })
  })

  it('closes a tab where it is, and counts its unsaved edits as the project’s', () => {
    const beside = { ...file, id: 'v1', taskId: 'project:p' }
    const { ws, api } = make({ chat: { views: [beside, { ...file, id: 'own' }], activeViewId: 'v1' } })
    const store = from(api)
    store.closeView('project:p', 'v1')
    expect(ws.closeView).toHaveBeenCalledWith('chat', 'v1')
    expect(store.taskUi['project:p']!.views).toEqual([beside])
  })

  it('shows a folder in Files on that project, not on the chat’s own folder', () => {
    const { ws, api } = make()
    from(api).setSidebar('explorer')
    expect(saved.target).toHaveBeenCalledWith('local', 'chat', 'project:p')
    expect(ws.setSidebar).toHaveBeenCalledWith('explorer')
  })

  it('changes nothing for a thread of the same checkout', () => {
    const { api } = make()
    expect(borrowedStore(api, { hostId: 'local', owner: 'project:p', pane: 'thread', readOnly: false })).toBe(api)
  })
})
