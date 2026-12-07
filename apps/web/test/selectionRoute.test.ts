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
    showRamu: vi.fn(),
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
  // Ramu's chat shows itself, not a thread left open from Ramu's list.
  expect(applyDestination(store, { kind: 'ramu' })).toBe(true)
  expect(store.showRamu).toHaveBeenCalled()
})

it('opens a Needs you row on another host in Needs you, not in whichever section that host showed last', () => {
  const calls: string[] = []
  const store = {
    tasks: [{ id: 'held' }],
    openTask: (id: string) => calls.push(`open:${id}`),
    openView: vi.fn(),
    setSidebar: (section: string) => calls.push(`section:${section}`),
    openProject: vi.fn(),
    newTask: vi.fn(),
    showRamu: vi.fn(),
  } as unknown as DestinationTarget
  expect(applyDestination(store, { kind: 'task', taskId: 'held', section: 'needs-you' })).toBe(true)
  expect(calls).toEqual(['section:needs-you', 'open:held'])
  calls.length = 0
  applyDestination(store, { kind: 'task', taskId: 'held' })
  expect(calls).toEqual(['open:held'])
})

it('opens a destination the store already holds without waiting, and waits only for one it has not seen', () => {
  const store = { tasks: [{ id: 'held' }], projects: [{ id: 'kept' }] } as never
  expect(needsRefresh({ kind: 'task', taskId: 'held' }, store)).toBe(false)
  expect(needsRefresh({ kind: 'project', projectId: 'kept' }, store)).toBe(false)
  expect(needsRefresh({ kind: 'task', taskId: 'from-phone' }, store)).toBe(true)
  expect(needsRefresh({ kind: 'project', projectId: 'new' }, store)).toBe(true)
  expect(needsRefresh({ kind: 'needs-you' }, store)).toBe(false)
})

it("opens Ramu's chat and its topics on the Ramu page, where opening them marks them seen", () => {
  const store = {
    tasks: [
      { id: 'main', kind: 'ramu-chat' },
      { id: 'topic-chat', kind: 'ramu-chat', topic: { id: 'tp', title: 'Launch' } },
      { id: 'thread' },
    ],
    openTask: vi.fn(),
    openView: vi.fn(),
    showRamu: vi.fn(),
  } as unknown as DestinationTarget
  const openRamuChat = vi.fn()
  expect(applyDestination(store, { kind: 'task', taskId: 'main', sessionId: 's' }, openRamuChat)).toBe(true)
  expect(openRamuChat).toHaveBeenLastCalledWith(null)
  applyDestination(store, { kind: 'task', taskId: 'topic-chat', sessionId: 's' }, openRamuChat)
  expect(openRamuChat).toHaveBeenLastCalledWith('tp')
  // A link to one of the chat's messages scrolls the chat there, still on the Ramu page.
  applyDestination(store, { kind: 'task', taskId: 'main', sessionId: 's', sourceSeq: 4 }, openRamuChat)
  expect(store.openView).toHaveBeenLastCalledWith('main', expect.objectContaining({ kind: 'agent', sourceSeq: 4 }))
  expect(store.showRamu).toHaveBeenCalledTimes(3)
  expect(store.openTask).not.toHaveBeenCalled()
  applyDestination(store, { kind: 'task', taskId: 'thread' }, openRamuChat)
  expect(store.openTask).toHaveBeenCalledWith('thread')
})

describe('an alert click', () => {
  const tasks = [
    { id: 'main', kind: 'ramu-chat' },
    { id: 'topic-chat', kind: 'ramu-chat', topic: { id: 'tp', title: 'Launch' } },
    { id: 'thread' },
    { id: 'other' },
  ]
  /** A store whose screen follows the real rules, so the test reads which header shows. */
  const screen = (start: Partial<WorkspaceUiState>) => {
    let ui: WorkspaceUiState = { openTaskIds: [], activeTaskId: null, sidebar: 'ramu', ...start }
    const views: [string, unknown][] = []
    const topics: (string | null)[] = []
    const store = {
      tasks,
      setSidebar: (sidebar: WorkspaceUiState['sidebar']) => (ui = { ...ui, sidebar }),
      openTask: (taskId: string) => (ui = activateWorkspaceContext(ui, taskId)),
      openView: (taskId: string, view: unknown) => views.push([taskId, view]),
      showRamu: () => (ui = { ...ui, sidebar: 'ramu', activeTaskId: null }),
      openProject: vi.fn(),
      newTask: vi.fn(),
    } as unknown as DestinationTarget
    const click = (destination: Omit<Extract<HostDestination, { kind: 'alert' }>, 'kind'>) =>
      applyDestination(store, { kind: 'alert', ...destination }, (topic) => topics.push(topic))
    return {
      click,
      header: () => (showsThread(ui, false) ? ui.activeTaskId : null),
      sidebar: () => ui.sidebar,
      views,
      topics,
    }
  }
  const starts: Partial<WorkspaceUiState>[] = [
    { sidebar: 'ramu' },
    { sidebar: 'ramu', activeTaskId: 'other' },
    { sidebar: 'projects', activeTaskId: 'other' },
    { sidebar: 'needs-you', activeTaskId: 'other' },
  ]

  it('opens the main chat or a topic on the Ramu page with no thread header above it, whatever was on screen', () => {
    for (const start of starts) {
      const main = screen(start)
      main.click({ taskId: 'main', sessionId: 's' })
      expect(main.header()).toBeNull()
      expect(main.sidebar()).toBe('ramu')
      expect(main.topics).toEqual([null])
      const topic = screen(start)
      topic.click({ taskId: 'topic-chat', sessionId: 's' })
      expect(topic.header()).toBeNull()
      expect(topic.topics).toEqual(['tp'])
    }
  })

  it('opens a thread in Threads with its own header, whatever was on screen', () => {
    for (const start of starts) {
      const view = screen(start)
      view.click({ taskId: 'thread', sessionId: 's' })
      expect(view.header()).toBe('thread')
      expect(view.sidebar()).toBe('projects')
      expect(view.views).toEqual([['thread', { kind: 'agent', sessionId: 's' }]])
    }
  })

  it('scrolls to the question or approval it is about, in a thread and in the main chat', () => {
    const thread = screen({ sidebar: 'ramu' })
    thread.click({ taskId: 'thread', sessionId: 'helper', requestId: 'r1' })
    expect(thread.views).toEqual([['thread', { kind: 'agent', sessionId: 'helper', focusRequestId: 'r1' }]])
    const main = screen({ sidebar: 'projects', activeTaskId: 'other' })
    main.click({ taskId: 'main', sessionId: 's', requestId: 'r2' })
    expect(main.header()).toBeNull()
    expect(main.views).toEqual([['main', { kind: 'agent', sessionId: 's', focusRequestId: 'r2' }]])
  })

  it('waits for a conversation the store has not seen yet', () => {
    expect(needsRefresh({ kind: 'alert', taskId: 'new' }, { tasks, projects: [] } as never)).toBe(true)
    expect(needsRefresh({ kind: 'alert', taskId: 'main' }, { tasks, projects: [] } as never)).toBe(false)
  })
})
