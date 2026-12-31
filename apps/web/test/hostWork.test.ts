import { expect, it, vi } from 'vitest'
import type { Task } from '@ramu/shared/types'

const stores = vi.hoisted(() => new Map<string, { tasks: unknown[] }>())
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
}))
vi.mock('../src/workspace/hostStores', () => ({
  hostStores: { subscribe: () => () => {}, get: (host: string) => stores.get(host) ?? null },
}))
const { useHostWork } = await import('../src/workspace/hostWork')

const task = (id: string, patch: Partial<Task>) => ({ id, status: 'idle', executionState: 'idle', ...patch }) as Task

it('counts a host’s work and waits as its thread list does, and its own turns while its threads are not here', () => {
  stores.set('mac', {
    tasks: [
      task('works', { status: 'running', executionState: 'running' }),
      task('limit', { waitingUntil: 5 }),
      task('rests', {}),
    ],
  })
  const work = useHostWork([
    { id: 'mac', running: 9 },
    { id: 'mini', running: 2 },
  ])
  expect(work('mac')).toEqual({ working: 1, waiting: 1 })
  expect(work('mini')).toEqual({ working: 2, waiting: 0 })
  expect(work('gone')).toEqual({ working: 0, waiting: 0 })
})
