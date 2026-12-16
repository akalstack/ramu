import { expect, it } from 'vitest'
import { FITTED, wheelView } from '../src/chat/screenZoom'

const frame = { width: 400, height: 200 }

it('zooms where the pointer is on a pinch, never below the fitted picture or past the edges', () => {
  const zoomed = wheelView(FITTED, { ctrlKey: true, deltaX: 0, deltaY: -70 }, { x: 100, y: 0 }, frame, false)!
  expect(zoomed.scale).toBeGreaterThan(1)
  expect(zoomed.x).toBeLessThan(0)
  const corner = wheelView(FITTED, { ctrlKey: true, deltaX: 0, deltaY: -500 }, { x: 200, y: 100 }, frame, false)!
  expect(corner).toEqual({ scale: 4, x: -600, y: -300 })
  expect(wheelView(corner, { ctrlKey: true, deltaX: 0, deltaY: 900 }, { x: 0, y: 0 }, frame, false)).toEqual(FITTED)
})

it('leaves a plain wheel to the screen unless the person is only watching a zoomed picture', () => {
  const zoomed = { scale: 2, x: 0, y: 0 }
  const wheel = { ctrlKey: false, deltaX: 0, deltaY: 500 }
  expect(wheelView(zoomed, wheel, { x: 0, y: 0 }, frame, false)).toBeNull()
  expect(wheelView(FITTED, wheel, { x: 0, y: 0 }, frame, true)).toBeNull()
  expect(wheelView(zoomed, wheel, { x: 0, y: 0 }, frame, true)).toEqual({ scale: 2, x: 0, y: -100 })
})
