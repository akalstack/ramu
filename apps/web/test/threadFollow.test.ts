import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ told: [] as string[][], refuses: 0 }))
vi.mock('../src/ipc', () => ({
  bridge: {
    invoke: async (_method: string, _host: string, threads: string[]) => {
      host.told.push(threads)
      if (host.refuses-- > 0) throw new Error('The host did not answer in time')
    },
  },
}))
const { followThread } = await import('../src/views/agent/lib/threadFollow')

beforeEach(() => {
  vi.useFakeTimers()
  host.told = []
  host.refuses = 0
})
afterEach(() => vi.useRealTimers())

it('tells a host again until it knows which threads to stream, and says so then', async () => {
  host.refuses = 2
  const late = vi.fn()
  const follow = followThread('mini', 'a', late)
  await expect(follow.ready).rejects.toThrow('in time')
  await vi.advanceTimersByTimeAsync(1_000)
  expect(late).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(3_000)
  expect(host.told).toEqual([['a'], ['a'], ['a']])
  expect(late).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(host.told).toHaveLength(3)
  follow.stop()
  await vi.advanceTimersByTimeAsync(0)
  expect(host.told.at(-1)).toEqual([])
})

it('stops telling once no view shows a thread of that host', async () => {
  host.refuses = 10
  const follow = followThread('studio', 'a')
  await expect(follow.ready).rejects.toThrow()
  follow.stop()
  await vi.advanceTimersByTimeAsync(120_000)
  expect(host.told).toEqual([['a'], []])
})

it('hears once for two views of one thread, and streams it until both are closed', async () => {
  const one = followThread('air', 'a')
  const two = followThread('air', 'a')
  await Promise.all([one.ready, two.ready])
  expect(host.told).toEqual([['a']])
  one.stop()
  expect(host.told).toHaveLength(1)
  two.stop()
  await vi.advanceTimersByTimeAsync(0)
  expect(host.told.at(-1)).toEqual([])
})
