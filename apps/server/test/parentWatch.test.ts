import { expect, it, vi } from 'vitest'
import { watchParent } from '../src/parentWatch'

it('does nothing outside a test run', () => {
  expect(watchParent(() => {}, { env: {} })).toBeNull()
})

it('stops a test service once the process that started it is gone', async () => {
  vi.useFakeTimers()
  let parent = 500
  const gone = vi.fn()
  watchParent(gone, { env: { RAMU_E2E_HEADLESS: '1' }, ppid: () => parent, alive: () => true, intervalMs: 100 })
  vi.advanceTimersByTime(300)
  expect(gone).not.toHaveBeenCalled()
  // Orphaned: the system adopted it.
  parent = 1
  vi.advanceTimersByTime(100)
  expect(gone).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1000)
  expect(gone).toHaveBeenCalledTimes(1)
  vi.useRealTimers()
})

it('follows the process a script names in RAMU_EXIT_WITH_PID', () => {
  vi.useFakeTimers()
  const live = new Set([700])
  const gone = vi.fn()
  watchParent(gone, {
    env: { RAMU_E2E_HEADLESS: '1', RAMU_EXIT_WITH_PID: '700' },
    ppid: () => 1,
    alive: (pid) => live.has(pid),
    intervalMs: 100,
  })
  vi.advanceTimersByTime(300)
  expect(gone).not.toHaveBeenCalled()
  live.delete(700)
  vi.advanceTimersByTime(100)
  expect(gone).toHaveBeenCalledTimes(1)
  vi.useRealTimers()
})

it('has nothing to follow when it started already orphaned', () => {
  expect(watchParent(() => {}, { env: { RAMU_E2E_HEADLESS: '1' }, ppid: () => 1 })).toBeNull()
})
