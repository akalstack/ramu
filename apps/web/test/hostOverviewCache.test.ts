import { afterEach, expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

vi.mock('../src/ipc', () => ({ ramu: { on: () => () => {}, invoke: async () => ({}) } }))
vi.mock('../src/workspace/computers', () => ({ useComputers: () => null }))
vi.mock('../src/workspace/workspaceLifetime', () => ({
  onWorkspaceVisibility: () => () => {},
  workspaceVisible: () => true,
}))

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('keeps a host’s last rows on this device, so an offline host lists its threads after a restart', async () => {
  const data = new Map<string, string>()
  vi.stubGlobal('window', { ramu: { hostId: 'local' } })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size
    },
  })
  vi.useFakeTimers()
  const { rememberHostRows } = await import('../src/workspace/hostOverview')
  const { readLastOverview } = await import('../src/workspace/lastOverview')
  const task = { id: 't1', title: 'Fix login', lastActiveAt: 5, projectId: 'p1' } as unknown as Task
  rememberHostRows('studio', { tasks: [task], projects: [{ id: 'p1', name: 'app' } as never] })
  expect(readLastOverview('studio')).toBeUndefined()
  vi.advanceTimersByTime(2500)
  // A fresh start of the app reads it back for that host alone.
  vi.resetModules()
  const fresh = await import('../src/workspace/lastOverview')
  expect(fresh.readLastOverview('studio')).toMatchObject({
    tasks: [{ id: 't1' }],
    projects: [{ id: 'p1' }],
    errors: [],
  })
  expect(fresh.readLastOverview('other')).toBeUndefined()
})

it('reads another host’s held threads and brief again as soon as that host’s threads change', async () => {
  const listeners = new Map<string, (payload: { ids: string[] }) => void>()
  vi.doMock('../src/ipc', () => ({
    ramu: {
      on: (channel: string, listener: (payload: { ids: string[] }) => void) => {
        listeners.set(channel, listener)
        return () => {}
      },
      invoke: async () => ({}),
    },
  }))
  vi.stubGlobal('window', { ramu: { hostId: 'local' } })
  await import('../src/workspace/hostOverview')
  const { ipcQueryKeyOn, queryClient } = await import('../src/dataQueries')
  queryClient.setQueryData(ipcQueryKeyOn('studio', 'threads.held'), [{ taskId: 'archived-since' }])
  queryClient.setQueryData(ipcQueryKeyOn('studio', 'threads.brief'), { day: '2026-12-07' })
  queryClient.setQueryData(ipcQueryKeyOn('local', 'threads.held'), [])
  // The thread on studio was archived there: its workspace change arrives as host activity.
  listeners.get('computers:activity')?.({ ids: ['studio'] })
  expect(queryClient.getQueryState(ipcQueryKeyOn('studio', 'threads.held'))?.isInvalidated).toBe(true)
  expect(queryClient.getQueryState(ipcQueryKeyOn('studio', 'threads.brief'))?.isInvalidated).toBe(true)
  expect(queryClient.getQueryState(ipcQueryKeyOn('local', 'threads.held'))?.isInvalidated).toBe(false)
  vi.doUnmock('../src/ipc')
})
