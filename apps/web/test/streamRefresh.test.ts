import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createStreamRefresh, streamWait } from '../src/views/agent/lib/streamRefresh'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

const stream = () => {
  const shown = vi.fn()
  const refresh = createStreamRefresh(() => {
    refresh.cancel()
    shown()
  })
  return { shown, refresh }
}

it('shows a burst of reasoning ten times a second at most', () => {
  const { shown, refresh } = stream()
  for (let ms = 0; ms < 1000; ms += 20) {
    refresh.within(streamWait('thinking')!)
    vi.advanceTimersByTime(20)
  }
  expect(shown.mock.calls.length).toBeGreaterThan(7)
  expect(shown.mock.calls.length).toBeLessThanOrEqual(10)
})

it('does not hold the reply back for reasoning already waiting, and shows both at once', () => {
  const { shown, refresh } = stream()
  refresh.within(streamWait('thinking')!)
  refresh.within(streamWait('text')!)
  refresh.within(streamWait('tool-use')!)
  vi.advanceTimersByTime(33)
  expect(shown).toHaveBeenCalledTimes(1)
  expect(refresh.pending()).toBe(false)
  vi.advanceTimersByTime(500)
  expect(shown).toHaveBeenCalledTimes(1)
})

it('shows a sent message at once', () => {
  expect(streamWait('user')).toBeNull()
  expect(streamWait('result')).toBeNull()
})
