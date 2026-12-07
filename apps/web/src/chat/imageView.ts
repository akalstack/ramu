/** Where an image is drawn: its scale, and how far its centre is from the middle of the frame, in screen pixels. */
export interface ImageView {
  scale: number
  x: number
  y: number
}
export interface Size {
  width: number
  height: number
}

/** How far chrome drawn over the frame, such as the zoom bar, reaches in from each edge. */
export interface Insets {
  top: number
  right: number
  bottom: number
  left: number
}

export const MIN_SCALE = 0.05
export const MAX_SCALE = 32
/** Space kept around a fitted image. */
const FIT_MARGIN = 32
const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/**
 * The part of the frame nothing covers: its size, and how far its middle is from the frame's. Chrome that would leave
 * no room at all is ignored, so a tiny frame still shows the picture.
 */
export function visibleArea(frame: Size, insets: Insets = NO_INSETS): Size & { x: number; y: number } {
  const across = insets.left + insets.right < frame.width
  const down = insets.top + insets.bottom < frame.height
  const left = across ? insets.left : 0
  const right = across ? insets.right : 0
  const top = down ? insets.top : 0
  const bottom = down ? insets.bottom : 0
  return {
    width: frame.width - left - right,
    height: frame.height - top - bottom,
    x: (left - right) / 2,
    y: (top - bottom) / 2,
  }
}

/** The whole image in the middle of what the chrome leaves uncovered, never enlarged past its own size. */
export function fitView(image: Size, frame: Size, insets: Insets = NO_INSETS): ImageView {
  const area = visibleArea(frame, insets)
  // A margin only where there is room for one, so a small frame gives the picture all it has.
  const margin = (room: number) => (room > FIT_MARGIN * 4 ? room - FIT_MARGIN * 2 : room)
  const scale = Math.min(
    1,
    Math.max(1, margin(area.width)) / image.width,
    Math.max(1, margin(area.height)) / image.height,
  )
  return { scale: Math.max(MIN_SCALE, scale), x: area.x, y: area.y }
}

/**
 * Keeps the image within what the chrome leaves uncovered, as Photos does: a side larger than that moves only until its
 * edge meets the area's, so every part can be brought out from under the chrome, and a side that fits stays in the
 * area's middle.
 */
export function keepInFrame(view: ImageView, image: Size, frame: Size, insets: Insets = NO_INSETS): ImageView {
  const area = visibleArea(frame, insets)
  const reach = (size: number, room: number) => Math.max(0, (size * view.scale - room) / 2)
  const x = reach(image.width, area.width)
  const y = reach(image.height, area.height)
  return { scale: view.scale, x: clamp(view.x, area.x - x, area.x + x), y: clamp(view.y, area.y - y, area.y + y) }
}

/** Zooms to `scale` with the point of the image under `at` (from the middle of the frame) staying where it is. */
export function zoomTo(view: ImageView, scale: number, at: { x: number; y: number } = { x: 0, y: 0 }): ImageView {
  const next = clamp(scale, MIN_SCALE, MAX_SCALE)
  const ratio = next / view.scale
  return { scale: next, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }
}

const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8, 16, 32]
/** The next round zoom level up or down, as the zoom buttons step. */
export function stepScale(scale: number, direction: 1 | -1): number {
  // A hair of slack, so a scale that is one of the steps but for rounding still moves on to the next.
  return direction === 1
    ? (STEPS.find((step) => step > scale * 1.001) ?? MAX_SCALE)
    : (STEPS.findLast((step) => step < scale * 0.999) ?? MIN_SCALE)
}
