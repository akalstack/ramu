// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { IN_APP_CHAT_ID } from '@ramu/shared/chat/conversations'
import { NO_PROJECT } from '@ramu/shared/types'
import type { WorkspaceApi } from '../src/workspace/workspace'

// The window's real store: a chat with two threads it started, and a thread the person started.
const thread = (id: string, extra: object = {}) => ({
  id,
  projectId: 'p1',
  title: id,
  status: 'idle',
  createdAt: 1,
  lastActiveAt: 1,
  ...extra,
})
const started = { startedFrom: { groupId: 'g', taskId: 'chat', title: 'chat' } }
const answers: Record<string, unknown> = {
  'projects.list': [{ id: 'p1', name: 'web', root: '/code/web', createdAt: 0 }],
  'tasks.list': [
    thread('chat', { projectId: NO_PROJECT, channel: { id: IN_APP_CHAT_ID, name: 'Chat', inApp: true } }),
    thread('fix', started),
    thread('docs', started),
    thread('own'),
  ],
  'tasks.olderDone': { tasks: [], remaining: 0 },
  'ui.get': { workspace: { openTaskIds: ['own'], activeTaskId: 'own', sidebar: 'projects' }, tasks: {} },
}
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/settings/hostPreferences', () => ({ useHostPreferences: () => ({ previewTabs: true }) }))
vi.mock('../src/models/modelSetsCache', () => ({ warmModelSets: () => Promise.resolve() }))

let store: { current: WorkspaceApi }
let beside: typeof import('../src/workspace/besideThreads')

beforeEach(async () => {
  vi.resetModules()
  localStorage.clear()
  const invoke = vi.fn((method: string) => Promise.resolve(answers[method] ?? []))
  vi.stubGlobal('ramu', { hostId: 'local', invoke, invokeOn: vi.fn(), on: () => () => {} })
  const { WorkspaceProvider, useWorkspace } = await import('../src/workspace/workspace')
  beside = await import('../src/workspace/besideThreads')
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

it('opens a chat’s thread beside its chat from anywhere, and the conversation stays while another opens', () => {
  act(() => store.current.openTask('fix'))
  expect(store.current.ui.activeTaskId).toBe('chat')
  expect(store.current.taskUi['chat']!.activeViewId).toBe('threads')
  expect(beside.besideThread('local', 'chat')).toEqual({ host: 'local', taskId: 'fix' })
  act(() => store.current.openTask('docs'))
  expect(store.current.ui.activeTaskId).toBe('chat')
  expect(beside.besideThread('local', 'chat')?.taskId).toBe('docs')
})

it('gives a thread the window when asked, and one the person started always', () => {
  act(() => store.current.openTask('fix', 'full'))
  expect(store.current.ui.activeTaskId).toBe('fix')
  expect(beside.besideThread('local', 'chat')).toBeNull()
  act(() => store.current.openTask('own'))
  expect(store.current.ui.activeTaskId).toBe('own')
})

it('leads a chat’s tabs with its threads, which never save among them, and gives a thread no such tab', () => {
  act(() => store.current.openTask('chat'))
  act(() => store.current.openView('chat', { kind: 'explorer' }))
  expect(store.current.taskUi['chat']!.views.map((view) => view.kind)).toEqual(['threads', 'explorer'])
  act(() => store.current.openTask('own'))
  expect((store.current.taskUi['own']?.views ?? []).some((view) => view.kind === 'threads')).toBe(false)
})

it('opens a file of a thread beside in that thread’s own tabs, with the chat still on screen', () => {
  act(() => store.current.openTask('fix'))
  act(() => store.current.openTool('fix', 'scm'))
  expect(store.current.ui.activeTaskId).toBe('chat')
  expect(store.current.taskUi['fix']!.views.map((view) => view.kind)).toEqual(['scm'])
})
