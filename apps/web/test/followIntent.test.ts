import { expect, it } from 'vitest'
import {
  gestured,
  INPUT_SCROLL_MS,
  measured,
  newFollowIntent,
  pressed,
  scrolled,
  wentToEnd,
} from '../src/views/agent/lib/followIntent'

it('does not take an upward move nobody made for the reader letting go', () => {
  const intent = newFollowIntent(1000)
  // Rows above fold while a block arrives below: the browser pulls the view up, away from the end.
  scrolled(intent, 940, 200, 5000)
  expect(intent.released).toBe(false)
  // Typing in the message box is not scrolling.
  scrolled(intent, 900, 240, 5000 + INPUT_SCROLL_MS * 10)
  expect(intent.released).toBe(false)
})

it('lets go on a wheel turned up or a touch, and follows again once the reader is back at the end', () => {
  const intent = newFollowIntent(1000)
  gestured(intent, { kind: 'wheel', deltaY: 40 })
  expect(intent.released).toBe(false)
  gestured(intent, { kind: 'wheel', deltaY: -40 })
  expect(intent.released).toBe(true)
  scrolled(intent, 700, 300, 0)
  scrolled(intent, 900, 100, 10)
  expect(intent.released).toBe(true)
  scrolled(intent, 1000, 0, 20)
  expect(intent.released).toBe(false)
  gestured(intent, { kind: 'touch' })
  expect(intent.released).toBe(true)
})

it('keeps following when Send shrinks the message box and the view moves up but stays at the end', () => {
  const intent = newFollowIntent(1000)
  pressed(intent, 0, 'down')
  pressed(intent, 50, 'up')
  scrolled(intent, 940, 0, 70)
  expect(intent.released).toBe(false)
})

it('keeps following when a click on Send, while the agent works, moves the view off the end for a moment', () => {
  const intent = newFollowIntent(4286)
  pressed(intent, 5000, 'down')
  pressed(intent, 5010, 'up')
  wentToEnd(intent)
  scrolled(intent, 4199, 160, 5020)
  expect(intent.released).toBe(false)
  // What the reader does next is still theirs.
  scrolled(intent, 4387, 0, 5040)
  pressed(intent, 5100, 'down')
  scrolled(intent, 4300, 87, 5110)
  expect(intent.released).toBe(true)
  // Going back to the end follows again.
  wentToEnd(intent)
  expect(intent.released).toBe(false)
})

it('lets go when a drag, a click or a key moves the transcript up', () => {
  const drag = newFollowIntent(1000)
  pressed(drag, 0, 'down')
  scrolled(drag, 600, 400, 2000)
  expect(drag.released).toBe(true)

  const click = newFollowIntent(1000)
  pressed(click, 0, 'down')
  pressed(click, 50, 'up')
  scrolled(click, 990, 10, 70)
  expect(click.released).toBe(true)

  const late = newFollowIntent(1000)
  pressed(late, 0)
  scrolled(late, 900, 100, INPUT_SCROLL_MS)
  expect(late.released).toBe(false)
})

it('goes back to where the reader left a transcript hidden behind another thread, not where the browser puts it', () => {
  const intent = newFollowIntent(7827)
  gestured(intent, { kind: 'wheel', deltaY: -40 })
  expect(measured(intent, 686)).toBeUndefined()
  // Another thread is shown: this one measures 0 and has no scroll position.
  expect(measured(intent, 0)).toBeUndefined()
  expect(measured(intent, 0)).toBeUndefined()
  // Shown again, the browser has clamped it far above where it was read.
  expect(measured(intent, 686)).toBe(7827)
  expect(intent.lastTop).toBe(7827)
  expect(intent.released).toBe(true)
  // Resizing while on screen leaves the view to the list.
  expect(measured(intent, 500)).toBeUndefined()
})

it('shows the end of a transcript that was following when it was hidden', () => {
  const intent = newFollowIntent(4263)
  measured(intent, 0)
  expect(intent.hiddenTop).toBe(4263)
  expect(measured(intent, 686)).toBe('end')
  expect(intent.hiddenTop).toBeNull()
  expect(intent.released).toBe(false)
})
