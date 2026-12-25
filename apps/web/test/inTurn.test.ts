import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { inTurn } from '../src/lib/inTurn'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('runs what many parts ask for a few at a time, in the order they asked', () => {
  const ran: number[] = []
  for (let n = 0; n < 20; n++) inTurn(() => ran.push(n))
  expect(ran).toEqual([])
  vi.advanceTimersToNextTimer()
  expect(ran.length).toBeGreaterThan(0)
  expect(ran.length).toBeLessThan(10)
  vi.runAllTimers()
  expect(ran).toEqual(Array.from({ length: 20 }, (_, n) => n))
})

it('skips one that left the line, and still runs one asked for while others run', () => {
  const ran: string[] = []
  const leave = inTurn(() => ran.push('left'))
  inTurn(() => {
    ran.push('first')
    inTurn(() => ran.push('inside'))
  })
  leave()
  vi.runAllTimers()
  expect(ran).toEqual(['first', 'inside'])
  expect(vi.getTimerCount()).toBe(0)
})
