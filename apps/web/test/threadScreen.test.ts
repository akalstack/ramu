import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const cleanups = vi.hoisted(() => [] as (() => void)[])
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  // The hook runs as a plain function here: mounting is calling it.
  useRef: (initial: unknown) => ({ current: initial }),
  useEffect: (run: () => void | (() => void)) => {
    const undo = run()
    if (undo) cleanups.push(undo)
  },
}))
import { askThread, useThreadScreen } from '../src/workspace/threadScreen'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run())
})
afterEach(() => {
  cleanups.splice(0).forEach((undo) => undo())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('runs at once in the thread on screen, and only there', () => {
  const find = vi.fn()
  const other = vi.fn()
  useThreadScreen('t1', { find })
  useThreadScreen('t2', { find: other })
  askThread('t1', 'find')
  expect(find).toHaveBeenCalledTimes(1)
  expect(other).not.toHaveBeenCalled()
})

it('waits for a thread that is still opening, and for the part of it that can act', () => {
  const go = vi.fn()
  askThread('t1', 'continue')
  useThreadScreen('t1', { find: vi.fn() })
  expect(go).not.toHaveBeenCalled()
  useThreadScreen('t1', { continue: go })
  expect(go).toHaveBeenCalledTimes(1)
  useThreadScreen('t1', { continue: go })
  expect(go).toHaveBeenCalledTimes(1)
})

it('forgets an action whose thread never came up', () => {
  const find = vi.fn()
  askThread('t1', 'find')
  vi.advanceTimersByTime(20_000)
  useThreadScreen('t1', { find })
  expect(find).not.toHaveBeenCalled()
})
