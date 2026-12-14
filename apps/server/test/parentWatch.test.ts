import { expect, it, vi } from 'vitest'
import { endTestService, watchParent } from '../src/parentWatch'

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

it('exits a test service whose stop fails or never finishes', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const failed = vi.fn()
  endTestService(() => Promise.reject(new Error('profile is gone')), failed, 100)
  await vi.advanceTimersByTimeAsync(0)
  expect(failed).toHaveBeenCalledWith(1)
  const hung = vi.fn()
  endTestService(() => new Promise(() => {}), hung, 100)
  await vi.advanceTimersByTimeAsync(99)
  expect(hung).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(hung).toHaveBeenCalledWith(1)
  vi.restoreAllMocks()
  vi.useRealTimers()
})
