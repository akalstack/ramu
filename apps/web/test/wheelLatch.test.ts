import { expect, it } from 'vitest'
import { elementCanScrollY, wheelLatch } from '../src/chat/wheelLatch'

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

it('treats unscrolling containers as non-scrollable in both directions', () => {
  expect(elementCanScrollY({ scrollTop: 0, scrollHeight: 120, clientHeight: 120 }, 10)).toBe(false)
  expect(elementCanScrollY({ scrollTop: 0, scrollHeight: 120, clientHeight: 120 }, -10)).toBe(false)
  expect(elementCanScrollY({ scrollTop: 0, scrollHeight: 300, clientHeight: 120 }, 10)).toBe(true)
  expect(elementCanScrollY({ scrollTop: 0, scrollHeight: 300, clientHeight: 120 }, -10)).toBe(false)
  expect(elementCanScrollY({ scrollTop: 180, scrollHeight: 300, clientHeight: 120 }, 10)).toBe(false)
  expect(elementCanScrollY({ scrollTop: 180, scrollHeight: 300, clientHeight: 120 }, -10)).toBe(true)
})

it('starts a new gesture when a swipe follows the last one’s momentum without a pause', () => {
  const latch = wheelLatch()
  let atBottom = false
  const can = (deltaY: number) => (deltaY > 0 ? !atBottom : true)
  expect(latch({ deltaY: 30, timeStamp: 0 }, can)).toBe(true)
  atBottom = true
  // Momentum coasting down, 16ms apart: still the first gesture, held in the box.
  let time = 0
  for (const deltaY of [24, 18, 12, 8, 5, 3]) expect(latch({ deltaY, timeStamp: (time += 16) }, can)).toBe(true)
  // A fresh swipe before the momentum ends: it moves what is behind the box.
  expect(latch({ deltaY: 20, timeStamp: (time += 16) }, can)).toBe(false)
  expect(latch({ deltaY: 28, timeStamp: time + 16 }, can)).toBe(false)
})

it('keeps a steady drag in the box when its speed wobbles', () => {
  const latch = wheelLatch()
  let atBottom = false
  const can = (deltaY: number) => (deltaY > 0 ? !atBottom : true)
  expect(latch({ deltaY: 10, timeStamp: 0 }, can)).toBe(true)
  atBottom = true
  let time = 0
  for (const deltaY of [12, 9, 11, 8, 13, 10]) expect(latch({ deltaY, timeStamp: (time += 16) }, can)).toBe(true)
})
