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

export const MIN_SCALE = 0.05
export const MAX_SCALE = 32
/** Space kept around a fitted image, and the least of one that panning leaves in the frame. */
const FIT_MARGIN = 32
const KEEP_VISIBLE = 64

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))

/** The whole image in the middle of the frame, never enlarged past its own size. */
export function fitView(image: Size, frame: Size): ImageView {
  const scale = Math.min(
    1,
    Math.max(1, frame.width - FIT_MARGIN * 2) / image.width,
    Math.max(1, frame.height - FIT_MARGIN * 2) / image.height,
  )
  return { scale: Math.max(MIN_SCALE, scale), x: 0, y: 0 }
}

/** Keeps part of the image in the frame, so it can be moved freely and never lost. */
export function keepInFrame(view: ImageView, image: Size, frame: Size): ImageView {
  const reach = (size: number, room: number) => Math.max(0, (size * view.scale + room) / 2 - KEEP_VISIBLE)
  const x = reach(image.width, frame.width)
  const y = reach(image.height, frame.height)
  return { scale: view.scale, x: clamp(view.x, -x, x), y: clamp(view.y, -y, y) }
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
