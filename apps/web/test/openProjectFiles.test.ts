// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { WorkspaceApi } from '../src/workspace/workspace'

// The window's real store, on a host with two projects and a thread in the first.
const answers: Record<string, unknown> = {
  'projects.list': [
    { id: 'p1', name: 'web', root: '/code/web', createdAt: 0 },
    { id: 'p2', name: 'api', root: '/code/api', createdAt: 0 },
  ],
  'tasks.list': [{ id: 't1', projectId: 'p1', title: 'Fix it', status: 'idle', createdAt: 1, lastActiveAt: 1 }],
  'tasks.olderDone': { tasks: [], remaining: 0 },
  'ui.get': { workspace: { openTaskIds: [], activeTaskId: null, sidebar: 'projects' }, tasks: {} },
}
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/settings/hostPreferences', () => ({ useHostPreferences: () => ({ previewTabs: true }) }))
vi.mock('../src/models/modelSetsCache', () => ({ warmModelSets: () => Promise.resolve() }))

let store: { current: WorkspaceApi }
const shown = () => {
  const ctx = store.current.ui.activeTaskId
  const ui = ctx ? store.current.taskUi[ctx] : undefined
  return { ctx, view: ui?.views.find((view) => view.id === ui.activeViewId)?.kind ?? null }
}

beforeEach(async () => {
  vi.resetModules()
  localStorage.clear()
  const invoke = vi.fn((method: string) => Promise.resolve(answers[method] ?? []))
  vi.stubGlobal('ramu', { hostId: 'local', invoke, invokeOn: vi.fn(), on: () => () => {} })
  const { WorkspaceProvider, useWorkspace } = await import('../src/workspace/workspace')
  let ready = false
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(WorkspaceProvider, {
      children: (loaded) => {
        ready = loaded
        return children
      },
    })
  store = renderHook(() => useWorkspace(), { wrapper }).result
  await waitFor(() => expect(ready).toBe(true))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens a project on its own Files with nothing open', () => {
  act(() => store.current.openProject('p2'))
  expect(shown()).toEqual({ ctx: 'project:p2', view: 'explorer' })
  expect(store.current.composing).toBeNull()
})

it('opens a project on its Files from another project’s thread, whose tabs stay as they were', () => {
  act(() => store.current.openTask('t1'))
  const before = store.current.taskUi['t1']
  act(() => store.current.openProject('p2'))
  expect(shown()).toEqual({ ctx: 'project:p2', view: 'explorer' })
  expect(store.current.taskUi['t1']).toEqual(before)
  expect(store.current.taskUi['project:p1']).toBeUndefined()
})

it('leaves New thread, another section and a hidden panel for the project’s Files, without a second Files tab', () => {
  act(() => store.current.openProject('p2'))
  act(() => store.current.hideWorkspace('project:p2'))
  act(() => store.current.newTask('p1'))
  act(() => store.current.setSidebar('pulls'))
  act(() => store.current.openProject('p2'))
  expect(shown()).toEqual({ ctx: 'project:p2', view: 'explorer' })
  expect(store.current.composing).toBeNull()
  expect(store.current.ui.sidebar).toBe('projects')
  expect(store.current.taskUi['project:p2']!.views).toHaveLength(1)
})

it('shows New thread’s message box though the project’s chat side was maximized away', async () => {
  const { hostStorageFor } = await import('../src/hostStorage')
  hostStorageFor('local').setItem('ramu.layout.chat.project:p2', 'hidden')
  act(() => store.current.newTask('p2'))
  expect(store.current.composing).toBe('p2')
  expect(hostStorageFor('local').getItem('ramu.layout.chat.project:p2')).toBe('shown')
})

it('keeps a file open in the project, whose files are listed beside it, and adds no Files tab', () => {
  act(() => store.current.openProject('p2'))
  act(() => store.current.openView('project:p2', { kind: 'file', repoId: 'r', path: 'a.ts', preview: true }))
  act(() => store.current.openTask('t1'))
  act(() => store.current.openProject('p2'))
  expect(shown()).toEqual({ ctx: 'project:p2', view: 'file' })
  expect(store.current.taskUi['project:p2']!.views.map((view) => view.kind)).toEqual(['file'])
})
