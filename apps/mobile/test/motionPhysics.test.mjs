import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MOTION } from '../../../packages/shared/src/tokens.ts'
import {
  EXIT_MS,
  flickPasses,
  motionMs,
  project,
  pulseLevel,
  pulsePhase,
  RELEASE_SPRING,
  rubberband,
  SETTLE_SPRING,
} from '../src/runtime/motionPhysics.ts'

test('a flick is projected along its direction, and standing still goes nowhere', () => {
  assert.equal(project(0), 0)
  assert.ok(project(1000) > 400)
  assert.equal(project(-800), -project(800))
})

test('a quick short swipe passes a dismissal threshold that a slow one of the same length does not', () => {
  assert.equal(flickPasses(10, 1500, 40), true)
  assert.equal(flickPasses(10, 0, 40), false)
  assert.equal(flickPasses(60, 0, 40), true)
  // A flick back the other way keeps it, however far it was pulled.
  assert.equal(flickPasses(60, -1500, 40), false)
})

test('past an edge the element follows less the further the finger goes, on either side', () => {
  const near = rubberband(20, 400)
  const far = rubberband(400, 400)
  assert.ok(near > 0 && near < 20)
  assert.ok(far < 400 / 2)
  assert.ok(far - rubberband(200, 400) < rubberband(200, 400) - rubberband(0, 400))
  assert.equal(rubberband(-20, 400), -near)
  assert.equal(rubberband(50, 0), 0)
})

test('springs and exits come from the shared motion tokens, and Reduce Motion drops durations to nothing', () => {
  assert.equal(SETTLE_SPRING.duration, MOTION.sheetMs)
  assert.equal(SETTLE_SPRING.overshootClamping, true)
  assert.ok(RELEASE_SPRING.dampingRatio < 1)
  assert.ok(EXIT_MS < MOTION.enterMs)
  assert.equal(motionMs(MOTION.enterMs, false), MOTION.enterMs)
  assert.equal(motionMs(MOTION.enterMs, true), 0)
})

test('a tool pulse reads its phase off the clock, so a label that starts later carries on rather than restarting', () => {
  const period = 2200
  assert.equal(pulsePhase(0, period), 0)
  assert.equal(pulsePhase(550, period), 0.25)
  // A label mounted whole periods later stands at the same point of its pulse.
  assert.equal(pulsePhase(550 + 7 * period, period), pulsePhase(550, period))
  assert.equal(pulsePhase(-550, period), 0.75)
})

test('a tool pulse is dark at the start of its period, brightest halfway, and eases back', () => {
  assert.equal(pulseLevel(0), 0)
  assert.equal(pulseLevel(0.5), 1)
  assert.ok(Math.abs(pulseLevel(1)) < 1e-9)
  assert.ok(Math.abs(pulseLevel(0.25) - 0.5) < 1e-9)
})
