import { expect, it } from 'vitest'
import { wheelLatch } from '../src/chat/wheelLatch'

it('keeps a gesture where it started, and lets a new one at the end move the page', () => {
  const latch = wheelLatch()
  let atBottom = false
  const can = (deltaY: number) => (deltaY > 0 ? !atBottom : true)
  expect(latch({ deltaY: 10, timeStamp: 0 }, can)).toBe(true)
  atBottom = true
  // The same gesture, its momentum too, stays inside after reaching the end.
  expect(latch({ deltaY: 10, timeStamp: 50 }, can)).toBe(true)
  expect(latch({ deltaY: 10, timeStamp: 120 }, can)).toBe(true)
  // A pause, then a new gesture at the end: it moves what is behind.
  expect(latch({ deltaY: 10, timeStamp: 600 }, can)).toBe(false)
  expect(latch({ deltaY: 10, timeStamp: 650 }, can)).toBe(false)
  // Scrolling back up from the end starts inside again.
  expect(latch({ deltaY: -10, timeStamp: 1200 }, can)).toBe(true)
})
