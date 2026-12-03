import { expect, it } from 'vitest'
import { fitView, keepInFrame, MAX_SCALE, MIN_SCALE, stepScale, zoomTo } from '../src/chat/imageView'

const frame = { width: 1064, height: 664 }

it('fits a large image whole and leaves a small one at its own size', () => {
  expect(fitView({ width: 2000, height: 1000 }, frame)).toEqual({ scale: 0.5, x: 0, y: 0 })
  expect(fitView({ width: 100, height: 100 }, frame).scale).toBe(1)
})

it('keeps the point under the pointer still while zooming, and stays within its limits', () => {
  const view = { scale: 0.5, x: 30, y: -20 }
  const at = { x: 200, y: 100 }
  const next = zoomTo(view, 2, at)
  expect((at.x - next.x) / next.scale).toBeCloseTo((at.x - view.x) / view.scale)
  expect((at.y - next.y) / next.scale).toBeCloseTo((at.y - view.y) / view.scale)
  expect(zoomTo(view, 1000).scale).toBe(MAX_SCALE)
  expect(zoomTo(view, 0).scale).toBe(MIN_SCALE)
})

it('keeps the image within the frame: a larger side moves only to its edge, a side that fits stays centred', () => {
  const image = { width: 400, height: 200 }
  // At 4×, 1600 × 800: wider and taller than the frame, so it moves only until an edge meets the frame's.
  const moved = keepInFrame({ scale: 4, x: 9000, y: -9000 }, image, frame)
  expect(moved.x).toBe((1600 - frame.width) / 2)
  expect(moved.y).toBe(-(800 - frame.height) / 2)
  // At its own size it fits, so it does not move at all.
  expect(keepInFrame({ scale: 1, x: 10, y: 5 }, image, frame)).toEqual({ scale: 1, x: 0, y: 0 })
})

it('steps to round levels from wherever the zoom is', () => {
  expect(stepScale(0.62, 1)).toBe(0.75)
  expect(stepScale(0.62, -1)).toBe(0.5)
  expect(stepScale(1, 1)).toBe(1.5)
  expect(stepScale(1, -1)).toBe(0.75)
  expect(stepScale(MAX_SCALE, 1)).toBe(MAX_SCALE)
})
