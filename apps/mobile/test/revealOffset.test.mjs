import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  boundedRevealOffset,
  clampedScrollOffset,
  resetToTopOffset,
  revealOffset,
  scrollRange,
} from '../src/runtime/revealOffset.ts'

const band = { top: 140, bottom: 700 }

test('a message already in view stays where it is', () => {
  assert.equal(revealOffset({ top: 300, height: 80 }, band, 500), null)
})

test('a message scrolled above the header brings the page up to it', () => {
  // The error sits 600 points above the header while the person reads the bottom of the page.
  assert.equal(revealOffset({ top: -460, height: 120 }, band, 900), 300)
  // Never above the top of the page.
  assert.equal(revealOffset({ top: -40, height: 60 }, band, 100), 0)
})

test('a message under the floating action bar brings the page down to it', () => {
  assert.equal(revealOffset({ top: 690, height: 60 }, band, 0), 550)
})

test('scrollRange reports non-scrollable when content fits inside the viewport with iOS insets', () => {
  const fits = scrollRange({ viewport: 852, content: 600, insetTop: 98, insetBottom: 34 })
  assert.deepEqual(fits, { min: -98, max: -98, scrollable: false })

  const overflows = scrollRange({ viewport: 852, content: 1400, insetTop: 98, insetBottom: 34 })
  assert.deepEqual(overflows, { min: -98, max: 582, scrollable: true })

  // Unmeasured viewport or content is never treated as scrollable.
  assert.equal(scrollRange({ viewport: 0, content: 600, insetTop: 98 }).scrollable, false)
  assert.equal(scrollRange({ viewport: 852, content: 0, insetTop: 98 }).scrollable, false)
})

test('boundedRevealOffset does not scroll when a small file fits on screen', () => {
  // Phone at resting top under a 98pt nav bar, showing a 6-line file whose card sits below the PR header.
  const metrics = { offset: -98, viewport: 852, content: 620, insetTop: 98, insetBottom: 34 }
  assert.equal(boundedRevealOffset({ top: 440, height: 160 }, band, metrics), null)
})

test('boundedRevealOffset skips scrolling when the whole file card is already visible', () => {
  // Even if the page is slightly scrollable (e.g. bottom padding or footer), a short card already inside the band stays put.
  const metrics = { offset: -98, viewport: 852, content: 900, insetTop: 98, insetBottom: 34 }
  assert.equal(boundedRevealOffset({ top: 420, height: 180 }, band, metrics), null)
})

test('boundedRevealOffset clamps to maxOffset so medium files never overshoot and bounce back', () => {
  // Page overflows by 180pt (min -98, max 82), card starts at y=440 and extends below the band.
  const metrics = { offset: -98, viewport: 852, content: 900, insetTop: 98, insetBottom: 34 }
  // Desired would be -98 + 440 - 140 = 202, which exceeds max (82) and would bounce; clamped to 82.
  assert.equal(boundedRevealOffset({ top: 440, height: 420 }, band, metrics), 82)
})

test('boundedRevealOffset scrolls a large file cleanly to the top of the band', () => {
  const metrics = { offset: -98, viewport: 852, content: 3200, insetTop: 98, insetBottom: 34 }
  assert.equal(boundedRevealOffset({ top: 440, height: 2600 }, band, metrics), 202)
})

test('boundedRevealOffset returns to top once when switching from a scrolled large file to a small file', () => {
  const metrics = { offset: 1200, viewport: 852, content: 620, insetTop: 98, insetBottom: 34 }
  assert.equal(boundedRevealOffset({ top: -700, height: 160 }, band, metrics), -98)
})

test('clampedScrollOffset skips no-op and small-file jumps', () => {
  const small = { offset: -98, viewport: 852, content: 500, insetTop: 98, insetBottom: 34 }
  assert.equal(clampedScrollOffset(0, small), null)
  assert.equal(clampedScrollOffset(240, small), null)

  const large = { offset: 100, viewport: 852, content: 2400, insetTop: 98, insetBottom: 34 }
  assert.equal(clampedScrollOffset(100.5, large), null)
  assert.equal(clampedScrollOffset(5000, large), 1582)
})

test('resetToTopOffset only scrolls when actually scrolled past the top', () => {
  assert.equal(resetToTopOffset({ offset: -98, viewport: 852, content: 500, insetTop: 98 }), null)
  assert.equal(resetToTopOffset({ offset: 0, viewport: 852, content: 500, insetTop: 0 }), null)
  assert.equal(resetToTopOffset({ offset: 420, viewport: 852, content: 500, insetTop: 98 }), -98)
  assert.equal(resetToTopOffset({ offset: 420, viewport: 852, content: 500, insetTop: 0 }), 0)
})
