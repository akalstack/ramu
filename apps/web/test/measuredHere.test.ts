import { interactiveHtml } from '@ramu/shared/interactive'
import { expect, it } from 'vitest'
import { measuredHere } from '../src/interactive/measuredHere'

it('takes a height measured at the width the frame has, and one that names no width', () => {
  expect(measuredHere({ width: 640 }, 640)).toBe(true)
  expect(measuredHere({ width: 640 }, 640.6)).toBe(true)
  expect(measuredHere({}, 640)).toBe(true)
  // Sent across the whole window, read once the card is back in its place.
  expect(measuredHere({ width: 1400 }, 640)).toBe(false)
})

it('has every document say the width it measured at', () => {
  expect(interactiveHtml('<p>x</p>', 'i')).toContain("send('height',h,undefined,innerWidth)")
})
