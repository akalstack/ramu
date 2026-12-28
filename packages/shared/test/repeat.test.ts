import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { repeat } from '../src/repeat'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('never starts again while the last run goes, and stops when told', async () => {
  let runs = 0
  let answer!: () => void
  const stop = repeat(() => {
    runs++
    return new Promise<void>((resolve) => (answer = resolve))
  }, 1000)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(runs).toBe(1)
  answer()
  await vi.advanceTimersByTimeAsync(1000)
  expect(runs).toBe(2)
  stop()
  answer()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(runs).toBe(2)
})

it('waits longer after each failure in a row, and at its own pace again once one works', async () => {
  const at: number[] = []
  let failing = true
  const start = Date.now()
  const stop = repeat(() => {
    at.push((Date.now() - start) / 1000)
    if (failing) throw new Error('no answer')
  }, 1000)
  await vi.advanceTimersByTimeAsync(15_000)
  expect(at).toEqual([1, 3, 7, 15])
  failing = false
  await vi.advanceTimersByTimeAsync(17_000)
  expect(at.slice(4)).toEqual([31, 32])
  stop()
})

it('does nothing while the page is hidden', async () => {
  const document = { visibilityState: 'hidden' }
  vi.stubGlobal('document', document)
  const work = vi.fn()
  const stop = repeat(work, 1000)
  await vi.advanceTimersByTimeAsync(5000)
  expect(work).not.toHaveBeenCalled()
  document.visibilityState = 'visible'
  await vi.advanceTimersByTimeAsync(1000)
  expect(work).toHaveBeenCalledOnce()
  stop()
})
