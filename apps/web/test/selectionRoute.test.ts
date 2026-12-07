import { expect, it, vi } from 'vitest'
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
  expect(store.showRamu).toHaveBeenCalledTimes(2)
  expect(store.openTask).not.toHaveBeenCalled()
  // Any other thread, or a link to one message of the chat, still opens as a thread.
  applyDestination(store, { kind: 'task', taskId: 'thread' }, openRamuChat)
  applyDestination(store, { kind: 'task', taskId: 'main', sessionId: 's', sourceSeq: 4 }, openRamuChat)
  expect(store.openTask).toHaveBeenCalledTimes(2)
  expect(openRamuChat).toHaveBeenCalledTimes(2)
})
