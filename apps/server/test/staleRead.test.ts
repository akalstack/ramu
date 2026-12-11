import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { StaleRead } from '../src/background/staleRead'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

function slow<T>() {
  const pending: { resolve: (value: T) => void; reject: (error: Error) => void }[] = []
  const read = vi.fn(() => new Promise<T>((resolve, reject) => pending.push({ resolve, reject })))
  return {
    read,
    answer: (value: T) => pending.shift()!.resolve(value),
    fail: () => pending.shift()!.reject(new Error('no')),
  }
}

it('waits for the first reading and gives it again while fresh', async () => {
  const { read, answer } = slow<number>()
  const stale = new StaleRead(read, { freshMs: 1000, lateMs: 100 })
  const first = stale.get()
  answer(1)
  expect(await first).toBe(1)
  expect(await stale.get()).toBe(1)
  expect(read).toHaveBeenCalledTimes(1)
})

it('gives the last reading when a new one is late, and the new one to the next caller', async () => {
  const { read, answer } = slow<number>()
  const changed = vi.fn()
  const stale = new StaleRead(read, { freshMs: 1000, lateMs: 100, changed })
  const first = stale.get()
  answer(1)
  await first
  vi.advanceTimersByTime(2000)
  const second = stale.get()
  await vi.advanceTimersByTimeAsync(100)
  expect(await second).toBe(1)
  // Callers meanwhile share the one reading in progress.
  const third = stale.get()
  expect(read).toHaveBeenCalledTimes(2)
  answer(2)
  expect(await third).toBe(2)
  expect(changed).toHaveBeenCalledWith(2)
  expect(await stale.get()).toBe(2)
})

it('answers with a new reading that comes in time', async () => {
  const { read, answer } = slow<number>()
  const stale = new StaleRead(read, { freshMs: 1000, lateMs: 100 })
  const first = stale.get()
  answer(1)
  await first
  vi.advanceTimersByTime(2000)
  const second = stale.get()
  answer(5)
  expect(await second).toBe(5)
})

it('keeps the last reading when a new one fails, and waits again once cleared', async () => {
  const { read, answer, fail } = slow<number>()
  const stale = new StaleRead(read, { freshMs: 1000, lateMs: 100 })
  const first = stale.get()
  answer(1)
  await first
  vi.advanceTimersByTime(2000)
  const second = stale.get()
  fail()
  expect(await second).toBe(1)
  stale.clear()
  const third = stale.get()
  await vi.advanceTimersByTimeAsync(500)
  answer(9)
  expect(await third).toBe(9)
})
