import { test } from 'node:test'
import assert from 'node:assert/strict'
import { swipeArmed, swipeEnd, swipeOffset } from '../src/runtime/motionPhysics.ts'

/** A row 390 points wide with two actions on its right and Pin on its left. */
const room = { trailing: 146, leading: 96, row: 390, full: true }

test('a short swipe opens its side, and a slow drag back closes it', () => {
  assert.equal(swipeEnd(0, 49, 0, room), 'leading')
  assert.equal(swipeEnd(0, 47, 0, room), 'closed')
  assert.equal(swipeEnd(0, -74, 0, room), 'trailing')
  assert.equal(swipeEnd(0, -72, 0, room), 'closed')
  // A quick one opens however short it was; one turning back closes.
  assert.equal(swipeEnd(0, 15, 400, room), 'leading')
  assert.equal(swipeEnd(0, 90, -400, room), 'closed')
})

test('a long swipe runs the action from about halfway across, on both sides', () => {
  assert.equal(swipeArmed(0, 195, room), false)
  assert.equal(swipeArmed(0, 196, room), true)
  assert.equal(swipeEnd(0, 196, 0, room), 'run-leading')
  assert.equal(swipeEnd(0, -196, 0, room), 'run-trailing')
  // Pulled back before letting go, it only opens.
  assert.equal(swipeEnd(0, 100, 0, room), 'leading')
  // A flick past the buttons runs it sooner.
  assert.equal(swipeEnd(0, 110, 1300, room), 'run-leading')
  assert.equal(swipeEnd(0, -160, -1300, room), 'run-trailing')
})

test('closing an open row hard never runs what is on its other side', () => {
  assert.equal(swipeEnd(-146, 400, 3000, room), 'closed')
  assert.equal(swipeEnd(96, -400, -3000, room), 'closed')
  assert.equal(swipeArmed(-146, 400, room), false)
  assert.ok(swipeOffset(-146, 400, room) < 146)
})

test('a side with nothing on it resists the finger and does nothing', () => {
  const left = { ...room, leading: 0 }
  assert.equal(swipeEnd(0, 300, 2000, left), 'closed')
  assert.ok(swipeOffset(0, 300, left) < 160)
  const right = { ...room, trailing: 0 }
  assert.equal(swipeEnd(0, -300, -2000, right), 'closed')
  assert.ok(swipeOffset(0, -300, right) > -160)
  assert.equal(swipeOffset(0, 200, room), 200)
  assert.equal(swipeOffset(0, 900, room), 390)
  // Without a full swipe the left side only opens, however far it is pulled.
  assert.equal(swipeEnd(0, -380, -3000, { ...room, full: false }), 'trailing')
})
