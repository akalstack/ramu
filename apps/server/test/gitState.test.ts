import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GitStatePart } from '@ramu/shared/types'
import { GitStateCache } from '../src/workspace/gitState'

const CWD = '/repo'
let cache: GitStateCache
let announced: { revision: number; parts: GitStatePart[] }[]

beforeEach(() => {
  vi.useFakeTimers()
  announced = []
  cache = new GitStateCache((_cwd, revision, parts) => announced.push({ revision, parts }), {
    settleMs: 150,
    maxWaitMs: 1000,
    idleMs: 60_000,
  })
  cache.watch(CWD)
})
afterEach(() => {
  cache.close()
  vi.useRealTimers()
})

/** A loader that counts its runs and how many overlap, returning what `value` held when it started. */
function loader(initial: unknown, delayMs = 20) {
  const state = { value: initial, runs: 0, active: 0, maxActive: 0 }
  const load = async () => {
    state.runs++
    state.active++
    state.maxActive = Math.max(state.maxActive, state.active)
    const value = state.value
    await new Promise((resolve) => setTimeout(resolve, delayMs))
    state.active--
    return value
  }
  return { state, load }
}

it('builds once per settled burst however many clients read, and announces only parts that changed', async () => {
  const status = loader({ entries: [] })
  await Promise.all([
    vi.advanceTimersByTimeAsync(50),
    cache.read(CWD, 'status', status.load),
    cache.read(CWD, 'status', status.load),
  ])
  expect(status.state.runs).toBe(1)

  status.state.value = { entries: ['a.txt'] }
  for (let i = 0; i < 50; i++) {
    cache.changed(CWD, 'tree')
    await vi.advanceTimersByTimeAsync(5)
  }
  // Reads during the burst wait for it to settle instead of each running Git.
  const reads = [cache.read(CWD, 'status', status.load), cache.read(CWD, 'status', status.load)]
  await vi.advanceTimersByTimeAsync(400)
  expect(await Promise.all(reads)).toEqual([{ entries: ['a.txt'] }, { entries: ['a.txt'] }])
  expect(status.state.runs).toBe(2)
  expect(announced).toEqual([{ revision: 1, parts: ['status', 'lineStats'] }])

  // A burst that leaves the status as it was is rebuilt but not announced, and the value stays cached. Line stats
  // nobody read here are announced, since a client may still show them.
  cache.changed(CWD, 'tree')
  await vi.advanceTimersByTimeAsync(400)
  expect(status.state.runs).toBe(3)
  expect(announced.at(-1)).toEqual({ revision: 2, parts: ['lineStats'] })
  expect(await cache.read(CWD, 'status', status.load)).toEqual({ entries: ['a.txt'] })
  expect(status.state.runs).toBe(3)
})

it('leaves ref-only parts cached on working-tree changes and rebuilds them when refs move', async () => {
  const status = loader({ branch: 'main' })
  const branches = loader(['main'])
  await Promise.all([
    vi.advanceTimersByTimeAsync(50),
    cache.read(CWD, 'status', status.load),
    cache.read(CWD, 'branches', branches.load),
  ])
  cache.changed(CWD, 'tree')
  await vi.advanceTimersByTimeAsync(400)
  expect([status.state.runs, branches.state.runs]).toEqual([2, 1])

  branches.state.value = ['main', 'feature']
  cache.changed(CWD, 'refs')
  await vi.advanceTimersByTimeAsync(400)
  expect([status.state.runs, branches.state.runs]).toEqual([3, 2])
  // History and stashes were never read here, so whoever shows them is told to read them.
  expect(announced.at(-1)?.parts).toEqual(['lineStats', 'branches', 'history', 'stashes'])
})

it('never runs two builds of one checkout at once, and queues one follow-up for asks made meanwhile', async () => {
  const status = loader({ n: 0 }, 100)
  const first = cache.read(CWD, 'status', status.load)
  await vi.advanceTimersByTimeAsync(10)
  status.state.value = { n: 1 }
  const invalidated = cache.invalidate(CWD)
  const later = [cache.read(CWD, 'status', status.load), cache.read(CWD, 'status', status.load)]
  await vi.advanceTimersByTimeAsync(500)
  await invalidated
  expect(await first).toEqual({ n: 0 })
  expect(await Promise.all(later)).toEqual([{ n: 1 }, { n: 1 }])
  expect(status.state.maxActive).toBe(1)
  expect(status.state.runs).toBe(2)
})

it('rebuilds at once when Ramu changes the checkout, without waiting for the watcher', async () => {
  const stashes = loader([])
  await Promise.all([vi.advanceTimersByTimeAsync(50), cache.read(CWD, 'stashes', stashes.load)])
  stashes.state.value = [{ ref: 'stash@{0}' }]
  const invalidated = cache.invalidate(CWD)
  await vi.advanceTimersByTimeAsync(30)
  await invalidated
  expect(announced.at(-1)?.parts).toContain('stashes')
  expect(await cache.read(CWD, 'stashes', stashes.load)).toEqual([{ ref: 'stash@{0}' }])
  expect(stashes.state.runs).toBe(2)
})

it('settles a burst that never goes quiet after the longest wait', async () => {
  const status = loader({ n: 0 })
  await Promise.all([vi.advanceTimersByTimeAsync(50), cache.read(CWD, 'status', status.load)])
  for (let i = 0; i < 25; i++) {
    status.state.value = { n: i + 1 }
    cache.changed(CWD, 'tree')
    await vi.advanceTimersByTimeAsync(100)
  }
  // 2.5 s of changes 100 ms apart: settled by the longest wait, not once per change.
  expect(status.state.runs).toBeGreaterThanOrEqual(3)
  expect(status.state.runs).toBeLessThanOrEqual(4)
})

it('drops parts nobody read lately and announces them instead of rebuilding', async () => {
  const lineStats = loader({ added: 1 })
  await Promise.all([vi.advanceTimersByTimeAsync(50), cache.read(CWD, 'lineStats', lineStats.load)])
  await vi.advanceTimersByTimeAsync(61_000)
  cache.changed(CWD, 'tree')
  await vi.advanceTimersByTimeAsync(400)
  expect(lineStats.state.runs).toBe(1)
  expect(announced.at(-1)?.parts).toContain('lineStats')
})

it('does not cache a checkout nobody watches, but joins identical reads in flight', async () => {
  const status = loader({ n: 0 })
  const reads = [cache.read('/other', 'status', status.load), cache.read('/other', 'status', status.load)]
  await vi.advanceTimersByTimeAsync(50)
  await Promise.all(reads)
  expect(status.state.runs).toBe(1)
  await Promise.all([vi.advanceTimersByTimeAsync(50), cache.read('/other', 'status', status.load)])
  expect(status.state.runs).toBe(2)
})

it('does not keep a failed read', async () => {
  let fail = true
  const load = vi.fn(async () => {
    if (fail) throw new Error('not a Git repository')
    return { ok: true }
  })
  await expect(cache.read(CWD, 'status', load)).rejects.toThrow('not a Git repository')
  fail = false
  expect(await cache.read(CWD, 'status', load)).toEqual({ ok: true })
  expect(load).toHaveBeenCalledTimes(2)
})
