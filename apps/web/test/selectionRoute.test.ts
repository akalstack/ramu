import { describe, expect, it, vi } from 'vitest'
import type { HostDestination } from '@ramu/shared/hostOverview'
import { showsThread } from '@ramu/shared/sections'
import type { WorkspaceUiState } from '@ramu/shared/types'
import { activateWorkspaceContext } from '../src/workspace/workspaceModel'
import { applyDestination, needsRefresh, routeSelection, type DestinationTarget } from '../src/workspace/selectionRoute'

it('switches connected hosts in the shell and keeps unavailable hosts off screen', () => {
  expect(routeSelection({ host: 'studio', active: 'local', status: null, ready: false })).toBe('pending')
  expect(routeSelection({ host: 'studio', active: 'local', status: 'connected' })).toBe('switch')
  for (const status of ['offline', 'connecting', 'paused', 'rejected', null] as const)
    expect(routeSelection({ host: 'studio', active: 'local', status })).toBe('unavailable')
  expect(routeSelection({ host: 'local', active: 'local', status: null })).toBe('here')
})

it('opens a host that is away from its copy on this device, but never one that refused this device', () => {
  for (const status of ['offline', 'connecting', 'paused'] as const)
    expect(routeSelection({ host: 'studio', active: 'local', status, offlineCopy: true })).toBe('switch')
  expect(routeSelection({ host: 'studio', active: 'local', status: 'rejected', offlineCopy: true })).toBe('unavailable')
  expect(routeSelection({ host: 'studio', active: 'local', status: null, offlineCopy: true })).toBe('unavailable')
})

it('opens a host that is away without a copy only for a new thread, and never one that refused this device', () => {
  const route = (status: 'offline' | 'paused' | 'rejected', newThread: boolean) =>
    routeSelection({ host: 'studio', active: 'local', status, newThread })
  expect(route('offline', true)).toBe('switch')
  expect(route('paused', true)).toBe('switch')
  expect(route('offline', false)).toBe('unavailable')
  expect(route('rejected', true)).toBe('unavailable')
})

it('opens a destination only in the supplied host store, and a host-only selection preserves its tabs', () => {
  const store = {
    tasks: [{ id: 'same' }],
    openTask: vi.fn(),
    openView: vi.fn(),
    setSidebar: vi.fn(),
    openProject: vi.fn(),
    newTask: vi.fn(),
  } as unknown as DestinationTarget
  expect(applyDestination(store, { kind: 'task', taskId: 'missing' })).toBe(false)
  expect(store.openTask).not.toHaveBeenCalled()
  expect(applyDestination(store, { kind: 'task', taskId: 'same', sessionId: 'chat' })).toBe(true)
  expect(store.openView).toHaveBeenCalledWith('same', { kind: 'agent', sessionId: 'chat' })
  // A helper's request opens the helper's own session at the request.
  applyDestination(store, { kind: 'task', taskId: 'same', sessionId: 'helper', requestId: 'r1' })
  expect(store.openView).toHaveBeenLastCalledWith('same', { kind: 'agent', sessionId: 'helper', focusRequestId: 'r1' })
  expect(needsRefresh({ kind: 'task', taskId: 'same' }, null)).toBe(true)
  vi.clearAllMocks()
  expect(applyDestination(store, { kind: 'host' })).toBe(true)
  expect(store.openTask).not.toHaveBeenCalled()
  expect(store.setSidebar).not.toHaveBeenCalled()
})

it('opens a thread chosen in Needs you in Threads, with the thread list beside it and no Needs you list', () => {
  let ui: WorkspaceUiState = { openTaskIds: [], activeTaskId: null, sidebar: 'needs-you' }
  const store = {
    tasks: [{ id: 'held' }],
    openTask: (taskId: string) => (ui = activateWorkspaceContext(ui, taskId)),
    openView: vi.fn(),
    setSidebar: (sidebar: WorkspaceUiState['sidebar']) => (ui = { ...ui, sidebar }),
    openProject: vi.fn(),
    newTask: vi.fn(),
  } as unknown as DestinationTarget
  expect(applyDestination(store, { kind: 'task', taskId: 'held' })).toBe(true)
  expect(ui.sidebar).toBe('projects')
  expect(showsThread(ui, false) ? ui.activeTaskId : null).toBe('held')
})

it('opens a destination the store already holds without waiting, and waits only for one it has not seen', () => {
  const store = { tasks: [{ id: 'held' }], projects: [{ id: 'kept' }] } as never
  expect(needsRefresh({ kind: 'task', taskId: 'held' }, store)).toBe(false)
  expect(needsRefresh({ kind: 'project', projectId: 'kept' }, store)).toBe(false)
  expect(needsRefresh({ kind: 'task', taskId: 'from-phone' }, store)).toBe(true)
  expect(needsRefresh({ kind: 'project', projectId: 'new' }, store)).toBe(true)
  expect(needsRefresh({ kind: 'needs-you' }, store)).toBe(false)
})

describe('an alert click', () => {
  const tasks = [{ id: 'thread' }, { id: 'other' }]
  /** A store whose screen follows the real rules, so the test reads which header shows. */
  const screen = (start: Partial<WorkspaceUiState>) => {
    let ui: WorkspaceUiState = { openTaskIds: [], activeTaskId: null, sidebar: 'projects', ...start }
    const views: [string, unknown][] = []
    const store = {
      tasks,
      setSidebar: (sidebar: WorkspaceUiState['sidebar']) => (ui = { ...ui, sidebar }),
      openTask: (taskId: string) => (ui = activateWorkspaceContext(ui, taskId)),
      openView: (taskId: string, view: unknown) => views.push([taskId, view]),
      openProject: vi.fn(),
      newTask: vi.fn(),
    } as unknown as DestinationTarget
    const click = (destination: Omit<Extract<HostDestination, { kind: 'alert' }>, 'kind'>) =>
      applyDestination(store, { kind: 'alert', ...destination })
    return {
      click,
      header: () => (showsThread(ui, false) ? ui.activeTaskId : null),
      sidebar: () => ui.sidebar,
      views,
    }
  }
  const starts: Partial<WorkspaceUiState>[] = [
    { sidebar: 'pulls' },
    { sidebar: 'projects', activeTaskId: 'other' },
    { sidebar: 'needs-you', activeTaskId: 'other' },
  ]

  it('opens a thread in Threads with its own header, whatever was on screen', () => {
    for (const start of starts) {
      const view = screen(start)
      view.click({ taskId: 'thread', sessionId: 's' })
      expect(view.header()).toBe('thread')
      expect(view.sidebar()).toBe('projects')
      expect(view.views).toEqual([['thread', { kind: 'agent', sessionId: 's' }]])
    }
  })

  it('scrolls to the question or approval it is about', () => {
    const thread = screen({ sidebar: 'pulls' })
    thread.click({ taskId: 'thread', sessionId: 'helper', requestId: 'r1' })
    expect(thread.views).toEqual([['thread', { kind: 'agent', sessionId: 'helper', focusRequestId: 'r1' }]])
  })

  it('waits for a conversation the store has not seen yet', () => {
    expect(needsRefresh({ kind: 'alert', taskId: 'new' }, { tasks, projects: [] } as never)).toBe(true)
    expect(needsRefresh({ kind: 'alert', taskId: 'thread' }, { tasks, projects: [] } as never)).toBe(false)
  })
})

it('opens a failed thread at its error, and a thread for its pull request with that beside it', () => {
  const store = { tasks: [{ id: 't' }], openTask: vi.fn(), openView: vi.fn() } as unknown as DestinationTarget
  applyDestination(store, { kind: 'task', taskId: 't', sessionId: 's', failure: true })
  expect(store.openView).toHaveBeenLastCalledWith('t', { kind: 'agent', sessionId: 's', focusFailure: true })
  const pullRequest = { repoId: 'r', url: 'u', number: 7, title: 'Fix' }
  applyDestination(store, { kind: 'task', taskId: 't', sessionId: 's', pullRequest })
  expect(store.openView).toHaveBeenLastCalledWith('t', { kind: 'pull-request', ...pullRequest })
})

it('gives a thread the window only for a destination that asks for it', () => {
  const store = { tasks: [{ id: 'fix' }], openTask: vi.fn(), openView: vi.fn() } as unknown as DestinationTarget
  applyDestination(store, { kind: 'task', taskId: 'fix' })
  expect(store.openTask).toHaveBeenLastCalledWith('fix')
  applyDestination(store, { kind: 'task', taskId: 'fix', full: true })
  expect(store.openTask).toHaveBeenLastCalledWith('fix', 'full')
})
