import { expect, it } from 'vitest'
import { endFollow } from '../src/chat/endFollow'

/** A box 100px tall whose content grows, scrolled as a browser would: clamped to what it holds. */
const box = (height: number) => {
  let top = 0
  const el = {
    clientHeight: 100,
    scrollHeight: height,
    get scrollTop() {
      return top
    },
    set scrollTop(value: number) {
      top = Math.max(0, Math.min(value, el.scrollHeight - el.clientHeight))
    },
  }
  return {
    el,
    to(value: number) {
      el.scrollTop = value
    },
  }
}

it('keeps the newest line in view while the output grows', () => {
  const follow = endFollow()
  const { el } = box(300)
  follow.follow(el)
  expect(el.scrollTop).toBe(200)
  el.scrollHeight = 340
  follow.follow(el)
  expect(el.scrollTop).toBe(240)
})

it('lets go after the smallest move up, so the next line does not snap it back', () => {
  const follow = endFollow()
  const output = box(300)
  follow.follow(output.el)
  follow.scrolled(output.el)
  // A trackpad nudge of 4px: still within a few pixels of the end, but the reader's own move.
  output.to(196)
  follow.scrolled(output.el)
  output.el.scrollHeight = 320
  follow.follow(output.el)
  expect(output.el.scrollTop).toBe(196)
  expect(follow.following).toBe(false)
})

it('lets go on an upward wheel before the scroll is heard, and only when the box can move up', () => {
  const follow = endFollow()
  const output = box(300)
  follow.wheel(output.el, -10)
  // At the top already: the wheel scrolls what is behind the box, which keeps following once it grows.
  expect(follow.following).toBe(true)
  follow.follow(output.el)
  follow.wheel(output.el, -10)
  expect(follow.following).toBe(false)
})

it('follows again once the reader scrolls back to the end', () => {
  const follow = endFollow()
  const output = box(300)
  follow.follow(output.el)
  output.to(100)
  follow.scrolled(output.el)
  expect(follow.following).toBe(false)
  output.to(195)
  follow.scrolled(output.el)
  expect(follow.following).toBe(true)
})

it('keeps following when content shrinks and the box is clamped up to its new end', () => {
  const follow = endFollow()
  const output = box(300)
  follow.follow(output.el)
  output.el.scrollHeight = 250
  output.to(output.el.scrollTop)
  follow.scrolled(output.el)
  expect(follow.following).toBe(true)
})

it('stays on what was opened inside it, also when that ends at the end, until the reader goes there', () => {
  const follow = endFollow()
  const output = box(300)
  follow.follow(output.el)
  follow.hold(output.el)
  // The browser reports the move that showed the opened row; more arrives below it.
  follow.scrolled(output.el)
  output.el.scrollHeight = 500
  follow.follow(output.el)
  expect(output.el.scrollTop).toBe(200)
  output.to(400)
  follow.scrolled(output.el)
  expect(follow.following).toBe(true)
})

it('follows on when what was opened is closed at the end, and not when it is closed further up', () => {
  const follow = endFollow()
  const output = box(300)
  output.to(200)
  follow.hold(output.el)
  follow.resume(output.el)
  expect(follow.following).toBe(true)
  output.to(50)
  follow.hold(output.el)
  follow.resume(output.el)
  expect(follow.following).toBe(false)
})

it('shows the start of something already finished', () => {
  const follow = endFollow(false)
  const { el } = box(300)
  follow.follow(el)
  expect(el.scrollTop).toBe(0)
})
