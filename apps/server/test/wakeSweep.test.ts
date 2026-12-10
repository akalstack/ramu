import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { WakeSweep } from '../src/background/wakeSweep'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('runs once for a burst of wakes, and on the safety sweep with no wake at all', async () => {
  const work = vi.fn(async () => {})
  const sweep = new WakeSweep(work, 1_000, 60_000)
  sweep.wake()
  sweep.wake()
  sweep.wake()
  await vi.advanceTimersByTimeAsync(1_000)
  expect(work).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(58_999)
  expect(work).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1)
  expect(work).toHaveBeenCalledTimes(2)
  sweep.stop()
})

it('runs once more after a wake that came while it was running, and never after stopping', async () => {
  let finish!: () => void
  const work = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)))
  const sweep = new WakeSweep(work, 10, 60_000)
  sweep.wake()
  await vi.advanceTimersByTimeAsync(10)
  sweep.wake()
  await vi.advanceTimersByTimeAsync(10)
  expect(work).toHaveBeenCalledTimes(1)
  finish()
  await vi.advanceTimersByTimeAsync(0)
  expect(work).toHaveBeenCalledTimes(2)
  finish()
  sweep.stop()
  sweep.wake()
  await vi.advanceTimersByTimeAsync(120_000)
  expect(work).toHaveBeenCalledTimes(2)
})
