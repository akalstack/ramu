import { expect, it } from 'vitest'
import {
  awayFromEnd,
  closedAt,
  disclosed,
  gestured,
  heldPlace,
  INPUT_SCROLL_MS,
  measured,
  newFollowIntent,
  pressed,
  resized,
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

it('lets go on a wheel or finger turned up, and follows again once the reader is back at the end', () => {
  const intent = newFollowIntent(1000)
  gestured(intent, 40, 0)
  expect(intent.released).toBe(false)
  gestured(intent, -40, 0)
  expect(intent.released).toBe(true)
  scrolled(intent, 700, 300, 0)
  scrolled(intent, 900, 100, 10)
  expect(intent.released).toBe(true)
  gestured(intent, 40, 100)
  scrolled(intent, 1000, 0, 20)
  expect(intent.released).toBe(false)
})

it('stays let go when a scroll the list made to the end is heard after the reader turned up', () => {
  const intent = newFollowIntent(900)
  // New text came in and the list went to the end; the wheel is heard before that scroll is.
  gestured(intent, -40, 0)
  scrolled(intent, 1000, 0, 0)
  expect(intent.released).toBe(true)
  // The reader's own scroll, then the list's correction for a row above taking its height.
  scrolled(intent, 700, 300, 10)
  scrolled(intent, 1000, 0, 20)
  expect(intent.released).toBe(true)
  // Turning back is theirs, by wheel, key or the scrollbar.
  gestured(intent, 40, 300)
  scrolled(intent, 1000, 0, 30)
  expect(intent.released).toBe(false)
  gestured(intent, -40, 0)
  scrolled(intent, 700, 300, 40)
  pressed(intent, 50)
  scrolled(intent, 1000, 0, 900)
  expect(intent.released).toBe(false)
})

it('takes a scrollbar drag by its direction, also when a fold lands its first move at the end', () => {
  const intent = newFollowIntent(1000)
  pressed(intent, 0, 'down')
  gestured(intent, -25, 0)
  // The content shrank under the drag, so the view is at the new end; the list's own scroll there is heard as well.
  scrolled(intent, 700, 0, 500)
  scrolled(intent, 720, 0, 510)
  expect(intent.released).toBe(true)
  // Dragged back down in the same press.
  scrolled(intent, 500, 400, 600)
  gestured(intent, 25, 400)
  scrolled(intent, 1000, 0, 900)
  expect(intent.released).toBe(false)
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
  gestured(intent, -40, 0)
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

it('keeps the last line on the message box edge as it grows or shrinks a line, while following', () => {
  const intent = newFollowIntent(5000)
  // A line more in the box: the view is 22px shorter and the end is set in that frame.
  expect(resized(intent, 686, 664, 5686)).toBe(5022)
  expect(intent.lastTop).toBe(5022)
  // A line less: it goes back down to the same end, so the line moves once each way.
  expect(resized(intent, 664, 686, 5686)).toBe(5000)
  // The scroll that follows is not taken as the reader moving up.
  scrolled(intent, 5000, 0, 0)
  expect(intent.released).toBe(false)
  // Content shorter than the view stays at the top.
  expect(resized(intent, 686, 664, 300)).toBe(0)
})

it('leaves what the reader scrolled up to read where it is as the message box changes height', () => {
  const intent = newFollowIntent(5000)
  gestured(intent, -40, 0)
  expect(resized(intent, 686, 664, 5686)).toBeUndefined()
  expect(resized(intent, 664, 686, 5686)).toBeUndefined()
  expect(intent.lastTop).toBe(5000)
})

it('does nothing when the height did not change, or while the view is hidden', () => {
  const intent = newFollowIntent(5000)
  // Nor when the window grew by as much as the message box over its foot.
  expect(resized(intent, 686, 686, 5686)).toBeUndefined()
  expect(resized(intent, 686, 0, 5686)).toBeUndefined()
  expect(resized(intent, 0, 686, 5686)).toBeUndefined()
})

it('stops following when the reader opens a disclosure, so what opens grows below the row they clicked', () => {
  const intent = newFollowIntent(1000)
  disclosed(intent, false)
  expect(intent.released).toBe(false)
  disclosed(intent, true)
  expect(intent.released).toBe(true)
})

it('holds a pressed disclosure where it was as its row resizes, within what the view can scroll', () => {
  const intent = newFollowIntent(1000)
  // Pushed up 240px by the part it opened, the view moves up with it so the row stays under the pointer.
  expect(heldPlace(intent, 1000, 400, 160, 2000)).toBe(760)
  expect(intent.lastTop).toBe(760)
  // Nothing moved: the view is left alone.
  expect(heldPlace(intent, 760, 400, 400.3, 2000)).toBeUndefined()
  // Closing at the end: the view cannot go past the end, so it stops there.
  expect(heldPlace(intent, 1000, 400, 700, 1100)).toBe(1100)
  // Nor above the top.
  expect(heldPlace(intent, 100, 400, 100, 2000)).toBe(0)
  expect(heldPlace(intent, 0, 400, 100, 2000)).toBeUndefined()
})

it('stays let go when the view itself moves to show what opened, until the reader goes back to the end', () => {
  const intent = newFollowIntent(1000)
  disclosed(intent, true)
  // More streams in below: the reader stays on what they opened, and the way back is offered.
  expect(intent.released).toBe(true)
  expect(awayFromEnd(intent, 400)).toBe(true)
  // Scrolling down to the end follows again.
  gestured(intent, 40, 400)
  scrolled(intent, 1400, 0, 0)
  expect(intent.released).toBe(false)
})

it('follows again on a wheel turned down at the end, where nothing is left to scroll', () => {
  const intent = newFollowIntent(1000)
  disclosed(intent, true)
  gestured(intent, 40, 300)
  expect(intent.released).toBe(true)
  gestured(intent, 40, 0)
  expect(intent.released).toBe(false)
})

it('follows again when the disclosure that stopped it is closed back at the end, unless the reader scrolled', () => {
  const intent = newFollowIntent(1000)
  disclosed(intent, true)
  disclosed(intent, false)
  closedAt(intent, 240)
  expect(intent.released).toBe(true)
  closedAt(intent, 0)
  expect(intent.released).toBe(false)

  // Closing a tall one brings the end back into view for a reader who had scrolled up: they are at it again.
  disclosed(intent, true)
  gestured(intent, -40, 0)
  closedAt(intent, 300)
  expect(intent.released).toBe(true)
  closedAt(intent, 0)
  expect(intent.released).toBe(false)
})

it('offers no way back while a disclosure pressed at the end glides there', () => {
  const intent = newFollowIntent(1000)
  disclosed(intent, true)
  intent.headingToEnd = true
  expect(awayFromEnd(intent, 300)).toBe(false)
  wentToEnd(intent)
  expect(intent).toMatchObject({ released: false, headingToEnd: false })
})
