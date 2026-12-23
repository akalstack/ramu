// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { NavLocation } from '../src/navigation/history'
import type { WorkspaceApi } from '../src/workspace/workspace'

const remote = { showSection: vi.fn(), setSidebar: vi.fn() }
vi.mock('../src/ipc', () => ({ ramu: { on: () => () => {} } }))
vi.mock('../src/workspace/workspace', () => ({ publishedStore: () => remote }))

const files: NavLocation = { host: 'local', sidebar: 'projects', taskId: 'project:p1' }
const writing: NavLocation = { host: 'local', sidebar: 'projects', taskId: null, composing: 'p1' }
const ws = {
  ui: { openTaskIds: ['project:p1'] },
  tasks: [{ id: 't1' }],
  projects: [{ id: 'p1' }],
  showSection: vi.fn(),
  newTask: vi.fn(),
}
const select = vi.fn()
/** The window having shown `places` in turn. */
const visit = async (...places: NavLocation[]) => {
  const { useNavHistory } = await import('../src/navigation/useNavHistory')
  const hook = renderHook(
    (location: NavLocation) => useNavHistory({ ws: ws as unknown as WorkspaceApi, location, select }),
    { initialProps: places[0]! },
  )
  for (const place of places.slice(1)) hook.rerender(place)
  return () => act(() => hook.result.current.back())
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
})
afterEach(cleanup)

it('goes back to a project’s Files, and from them to New thread in the project it was starting in', async () => {
  const fromThread = await visit(files, { ...files, taskId: 't1' })
  fromThread()
  expect(ws.showSection).toHaveBeenCalledWith('projects', 'project:p1')
  cleanup()
  vi.resetModules()
  const fromFiles = await visit(writing, files)
  fromFiles()
  expect(ws.newTask).toHaveBeenCalledWith('p1')
})

it('opens New thread without a project once the one it was starting in is gone', async () => {
  const back = await visit({ ...writing, composing: 'removed' }, files)
  back()
  expect(ws.newTask).not.toHaveBeenCalled()
  expect(ws.showSection).toHaveBeenCalledWith('projects', null)
})

it('goes back to another host’s project as a project, without opening a tool in the thread that host shows', async () => {
  const back = await visit({ host: 'studio', sidebar: 'search', taskId: 'project:p9' }, files)
  back()
  expect(select).toHaveBeenCalledWith('studio', { kind: 'project', projectId: 'p9' })
  expect(remote.setSidebar).not.toHaveBeenCalled()
  expect(remote.showSection).toHaveBeenCalledWith('search', undefined)
})
