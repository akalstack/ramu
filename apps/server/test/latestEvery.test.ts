import { afterEach, expect, it, vi } from 'vitest'
import { LatestEvery } from '../src/providers/latestEvery'

afterEach(() => vi.useRealTimers())

it('sends the first update at once and then only the newest each step, flushing what is pending first', () => {
  vi.useFakeTimers()
  const sent: string[] = []
  const updates = new LatestEvery(250)
  updates.send('thought', () => sent.push('a'))
  updates.send('thought', () => sent.push('ab'))
  updates.send('thought', () => sent.push('abc'))
  expect(sent).toEqual(['a'])
  vi.advanceTimersByTime(250)
  expect(sent).toEqual(['a', 'abc'])
  updates.send('thought', () => sent.push('abcd'))
  // Something else the agent does sends the pending text first.
  updates.flush()
  expect(sent).toEqual(['a', 'abc', 'abcd'])
  updates.send('other', () => sent.push('x'))
  expect(sent.at(-1)).toBe('x')
  updates.send('other', () => sent.push('xy'))
  updates.clear()
  vi.advanceTimersByTime(1000)
  expect(sent.at(-1)).toBe('x')
})
