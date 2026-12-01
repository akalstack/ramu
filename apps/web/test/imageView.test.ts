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

it('never lets the image be moved out of sight', () => {
  const image = { width: 400, height: 200 }
  const lost = keepInFrame({ scale: 1, x: 9000, y: -9000 }, image, frame)
  expect(lost.x - image.width / 2).toBe(frame.width / 2 - 64)
  expect(lost.y + image.height / 2).toBe(-frame.height / 2 + 64)
  expect(keepInFrame({ scale: 1, x: 10, y: 5 }, image, frame)).toEqual({ scale: 1, x: 10, y: 5 })
})

it('steps to round levels from wherever the zoom is', () => {
  expect(stepScale(0.62, 1)).toBe(0.75)
  expect(stepScale(0.62, -1)).toBe(0.5)
  expect(stepScale(1, 1)).toBe(1.5)
  expect(stepScale(1, -1)).toBe(0.75)
  expect(stepScale(MAX_SCALE, 1)).toBe(MAX_SCALE)
})
