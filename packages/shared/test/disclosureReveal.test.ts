import { expect, it } from 'vitest'
import { REVEAL_PAD_PX, revealShift } from '../src/chat/disclosureReveal'

it('moves the view just far enough that the end of what opened shows above the edge', () => {
  // A tool call pressed at the end of a 600px view; its output runs 150px past the edge.
  expect(revealShift(560, 750, 600)).toBe(150 + REVEAL_PAD_PX)
  // Already in view, with room to spare or not: nothing moves, and never upward.
  expect(revealShift(100, 300, 600)).toBe(0)
  expect(revealShift(100, 600 - REVEAL_PAD_PX, 600)).toBe(0)
  expect(revealShift(-40, 300, 600)).toBe(0)
})

it('puts the pressed row at the top when what opened is taller than the view, and never pushes it out', () => {
  // 2000px of output: showing its end would take the row far above the view.
  expect(revealShift(560, 2560, 600)).toBe(560 - REVEAL_PAD_PX)
  // The row is at the top already, or above it: the view stays.
  expect(revealShift(REVEAL_PAD_PX, 2560, 600)).toBe(0)
  expect(revealShift(4, 2560, 600)).toBe(0)
})
