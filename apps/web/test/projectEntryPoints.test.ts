// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'

// Every way in ends in one call that names the project, so its Files never land in whatever was open before.
const { world, note } = vi.hoisted(() => {
  const world = { calls: [] as unknown[][] }
  return {
    world,
    note:
      (name: string) =>
      (...args: unknown[]) =>
        void world.calls.push([name, ...args]),
  }
})
vi.mock('../src/ipc', () => {
  const invoke = async (method: string) =>
    method === 'projects.inspect'
      ? { kind: 'repo', repos: [], root: '/code/api', name: 'api' }
      : method === 'projects.addFolder'
        ? { project: { id: 'p2' } }
        : undefined
  return {
    invoke,
    invokeOn: vi.fn(),
    invokerFor: () => invoke,
    invokeUncachedOn: vi.fn(),
    ramu: { pathForFile: () => '/code/api', on: () => () => {} },
    bridge: { on: () => () => {} },
  }
})
vi.mock('../src/chat/Notifications', () => ({ notifyError: note('error') }))
vi.mock('../src/workspace/TaskPane', () => ({ errorText: String }))
vi.mock('../src/workspace/HostProvider', () => ({
  useHost: () => ({ id: 'local', isLocal: true, invoke: async (...args: unknown[]) => note('invoke')(...args) }),
}))
vi.mock('../src/workspace/HostSelection', () => ({
  useHostSelection: () => ({ activeHost: 'local', select: note('select') }),
}))
const ws = {
  projects: [{ id: 'p2', name: 'api', root: '/code/api' }],
  bindings: {},
  workspaceOf: (id: string) => id,
  refresh: async () => {},
  openProject: note('openProject'),
  newTask: note('newTask'),
  setSidebar: note('setSidebar'),
  openTask: note('openTask'),
}
vi.mock('../src/workspace/workspace', () => ({ useWorkspace: () => ws, useWorkspaceOf: () => ws }))

import type { PaletteBatch } from '../src/palette/sources'
import { projectsSource } from '../src/palette/builtinSources'
import { useAddProject } from '../src/workspace/addProject'
import { useOpenFileMatch } from '../src/workspace/useOpenFileLink'

beforeEach(() => {
  world.calls.length = 0
})

it('opens the project picked in ⌘K', async () => {
  const found = (await projectsSource(ws as never).query('api', {} as never)) as PaletteBatch
  void found.results[0]!.run()
  expect(world.calls).toEqual([['openProject', 'p2']])
})

it('opens a project that was just added, on this host and on another', async () => {
  const here = renderHook(() => useAddProject()).result
  await act(() => here.current.addDropped([new File([], 'api')]))
  expect(world.calls).toEqual([['openProject', 'p2']])

  world.calls.length = 0
  const { onFolderPick } = await import('../src/workspace/addProject')
  const stop = onFolderPick((pick) => pick.resolve('/code/api'))
  const there = renderHook(() => useAddProject('server')).result
  await act(() => there.current.add())
  stop()
  expect(world.calls).toEqual([['select', 'server', { kind: 'project', projectId: 'p2' }]])
})

it('opens the project a linked folder belongs to, and shows any other folder in Finder', () => {
  const open = renderHook(() => useOpenFileMatch('t1')).result
  open.current({ repoId: 'host-files', path: 'code/api', kind: 'folder' } as never)
  expect(world.calls).toEqual([['openProject', 'p2']])
  world.calls.length = 0
  open.current({ repoId: 'host-files', path: 'tmp/clone', kind: 'folder' } as never)
  expect(world.calls).toEqual([['invoke', 'files.reveal', 't1', 'host-files', 'tmp/clone']])
})
