import { expect, it } from 'vitest'
import { fitView, keepInFrame, MAX_SCALE, MIN_SCALE, stepScale, visibleArea, zoomTo } from '../src/chat/imageView'

const frame = { width: 1064, height: 664 }

it('fits a large image whole and leaves a small one at its own size', () => {
  expect(fitView({ width: 2000, height: 1000 }, frame)).toEqual({ scale: 0.5, x: 0, y: 0 })
  expect(fitView({ width: 100, height: 100 }, frame).scale).toBe(1)
})

// The zoom bar's reach from the bottom, and a gallery's arrows' from the sides.
const chrome = { top: 0, right: 56, bottom: 58, left: 56 }

it('fits the whole image into what the zoom bar and arrows leave uncovered, centred there', () => {
  const area = visibleArea(frame, chrome)
  expect(area).toEqual({ width: 952, height: 606, x: 0, y: -29 })
  const contains = (image: { width: number; height: number }) => {
    const view = fitView(image, frame, chrome)
    const half = { width: (image.width * view.scale) / 2, height: (image.height * view.scale) / 2 }
    // Every edge of the drawn image lies inside the uncovered area, with the image's middle at the area's.
    expect(view.x).toBe(area.x)
    expect(view.y).toBe(area.y)
    expect(half.width * 2).toBeLessThanOrEqual(area.width)
    expect(half.height * 2).toBeLessThanOrEqual(area.height)
    expect(frame.height / 2 + view.y + half.height).toBeLessThanOrEqual(frame.height - chrome.bottom)
    expect(frame.width / 2 + view.x + half.width).toBeLessThanOrEqual(frame.width - chrome.right)
    return view
  }
  // Tall: its height decides, and it ends above the bar.
  expect(contains({ width: 600, height: 2400 }).scale).toBeCloseTo((606 - 64) / 2400)
  // Wide: its width decides, and it stays clear of the arrows.
  expect(contains({ width: 3000, height: 500 }).scale).toBeCloseTo((952 - 64) / 3000)
  // Very small: never enlarged, still in the middle of the uncovered area.
  expect(contains({ width: 40, height: 30 }).scale).toBe(1)
})

it('gives a frame too small for its chrome or a margin all the room it has', () => {
  expect(visibleArea({ width: 100, height: 40 }, chrome)).toEqual({ width: 100, height: 40, x: 0, y: 0 })
  expect(fitView({ width: 400, height: 400 }, { width: 100, height: 100 }).scale).toBe(0.25)
  expect(fitView({ width: 400, height: 400 }, { width: 0, height: 0 }).scale).toBe(MIN_SCALE)
})

it('pans a zoomed image only until its edges meet the uncovered area, so the part under the bar can be seen', () => {
  const image = { width: 600, height: 2400 }
  const area = visibleArea(frame, chrome)
  // At its own size it is taller than the area: scrolled to its end, its bottom edge sits on the bar's top.
  const end = keepInFrame({ scale: 1, x: 0, y: -9000 }, image, frame, chrome)
  expect(frame.height / 2 + end.y + 1200).toBe(frame.height - chrome.bottom)
  const start = keepInFrame({ scale: 1, x: 0, y: 9000 }, image, frame, chrome)
  expect(frame.height / 2 + start.y - 1200).toBe(0)
  // Its width fits, so sideways it stays in the area's middle.
  expect(keepInFrame({ scale: 1, x: 300, y: 0 }, image, frame, chrome).x).toBe(area.x)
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
