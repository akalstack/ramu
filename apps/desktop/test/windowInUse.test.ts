import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchWindowInUse } from '../src/main/windowInUse'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function watched() {
  const heard = new Map<string, () => void>()
  const changed = vi.fn()
  const left = watchWindowInUse({ on: (name: string, run: () => void) => heard.set(name, run) } as never, changed)
  return { left, changed, go: (name: 'focus' | 'blur') => heard.get(name)!() }
}

it('says a window was left once another app stays in front, and that it is back at once', () => {
  const { left, changed, go } = watched()
  expect(left()).toBe(false)
  go('blur')
  expect(left()).toBe(false)
  vi.advanceTimersByTime(1000)
  expect(left()).toBe(true)
  go('focus')
  expect(left()).toBe(false)
  expect(changed).toHaveBeenCalledTimes(2)
})

it('a glance at another app changes nothing', () => {
  const { left, changed, go } = watched()
  go('blur')
  vi.advanceTimersByTime(500)
  go('focus')
  vi.advanceTimersByTime(5000)
  expect(left()).toBe(false)
  expect(changed).not.toHaveBeenCalled()
})
