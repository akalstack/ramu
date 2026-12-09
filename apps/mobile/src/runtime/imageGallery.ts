// Gesture math runs on the UI thread during a pinch or drag, so these helpers are worklets.

/** One image a thread shows, where it sits in the transcript: its row, then its place within that row. */
export type GalleryImage = { uri: string; alt?: string; row: number; seq: number }

/**
 * The thread's images in reading order, each once: the viewer swipes through them as they appear. An image drawn twice
 * (an attachment quoted again) keeps its first place.
 */
export function galleryOrder(images: Iterable<GalleryImage>): GalleryImage[] {
  const first = new Map<string, GalleryImage>()
  for (const image of images) {
    const known = first.get(image.uri)
    if (!known || image.row < known.row || (image.row === known.row && image.seq < known.seq))
      first.set(image.uri, image)
  }
  return [...first.values()].sort((a, b) => a.row - b.row || a.seq - b.seq)
}

/** Double tap zooms in to this, or back to fit when already zoomed. */
export const DOUBLE_TAP_SCALE = 2.5
export const MAX_SCALE = 5

/** `fill` is the zoom at which the image covers the screen's width: a long page zooms straight to a readable size. */
export function doubleTapScale(scale: number, fill = 1): number {
  'worklet'
  return scale > 1.01 ? 1 : Math.max(DOUBLE_TAP_SCALE, fill)
}

/** How far past its own pixels a picture may be enlarged: further, a screenshot's text only gets blurrier. */
const PAST_NATIVE = 2.5

/**
 * The closest zoom: up to MAX_SCALE, but no further than the picture has pixels for (`native` is the zoom at which one
 * of its pixels fills one of the screen's), and always at least past filling the screen's width.
 */
export const maxScale = (fill: number, native = Infinity) =>
  Math.max(Math.min(MAX_SCALE, native * PAST_NATIVE), fill * 2, DOUBLE_TAP_SCALE)

/**
 * The room an image rests in: between the bars, so they never cover it, and inside the screen's rounded corners and
 * notch at the sides. Opposite ends leave the same room, which keeps it centred on the screen. A phone on its side has
 * little height between the bars, but the picture still fits there whole rather than under them.
 */
export function restBox(
  screen: { width: number; height: number },
  chrome: { top: number; bottom: number; left: number; right: number },
): { width: number; height: number } {
  return {
    width: Math.max(1, screen.width - 2 * Math.max(chrome.left, chrome.right)),
    height: Math.max(1, screen.height - 2 * Math.max(chrome.top, chrome.bottom)),
  }
}

/** The image's size at rest, fitted whole inside `rest`; until its own size is known, the room itself. */
export function fitBox(
  rest: { width: number; height: number },
  image: { width: number; height: number } | null,
): { width: number; height: number } {
  const ratio = image && image.width > 0 && image.height > 0 ? image.width / image.height : rest.width / rest.height
  return ratio > rest.width / rest.height
    ? { width: rest.width, height: rest.width / ratio }
    : { width: rest.height * ratio, height: rest.height }
}

/** The most an image is drawn above its resting size for detail, which bounds the memory it takes. */
const MAX_DETAIL = 4

/**
 * How many times its resting size an image is drawn while zoomed. A phone decodes a picture only as large as it is
 * drawn, so zooming that copy would blur a screenshot's text; drawn at its own size it stays sharp.
 */
export function detailScale(imagePixels: number, restPixels: number): number {
  if (!(imagePixels > 0 && restPixels > 0)) return 1
  return Math.min(MAX_DETAIL, Math.max(1, imagePixels / restPixels))
}

/**
 * How far a zoomed image may move each way before its edge would come away from the screen's edge: half of what the
 * enlarged image overhangs the screen, and nothing on an axis it does not overhang.
 */
export function panLimit(content: number, view: number, scale: number): number {
  'worklet'
  return Math.max(0, (content * scale - view) / 2)
}

export function clamp(value: number, limit: number): number {
  'worklet'
  return Math.min(limit, Math.max(-limit, value))
}

/** Where a zoom settles once the fingers lift: back to fit below it, back to the closest zoom past it. */
export function clampScale(scale: number, most = MAX_SCALE): number {
  'worklet'
  return Math.min(most, Math.max(1, scale))
}

/** How stiffly a pinch resists past fit or the closest zoom: 0 holds it, 1 follows the fingers. */
const SCALE_GIVE = 0.35

/** A pinch past fit or the closest zoom still moves, ever more slowly, then springs back when the fingers lift. */
export function rubberScale(scale: number, most = MAX_SCALE): number {
  'worklet'
  if (scale > most) return most * Math.pow(scale / most, SCALE_GIVE)
  if (scale < 1) return Math.pow(Math.max(scale, 0.01), SCALE_GIVE)
  return scale
}

/** A drag past an edge moves less the further it goes, as a scroll view does at its ends. */
export function rubberBand(value: number, limit: number, dimension: number): number {
  'worklet'
  const past = Math.abs(value) - limit
  if (past <= 0) return value
  const give = (1 - 1 / ((past * 0.55) / Math.max(1, dimension) + 1)) * dimension
  return Math.sign(value) * (limit + give)
}

/**
 * The image's offset that keeps the point first under the fingers under them now: it grows around that point by
 * `scale / startScale` and follows the fingers as they move. Points are measured from the screen's centre.
 */
export function focalOffset(start: number, startFocal: number, focal: number, startScale: number, scale: number) {
  'worklet'
  return focal - (startFocal - start) * (scale / startScale)
}

/**
 * A sideways drag on a zoomed image: the image moves as far as its edge, and what goes past the edge turns the page
 * instead.
 */
export function splitPastEdge(value: number, limit: number): { offset: number; past: number } {
  'worklet'
  const offset = clamp(value, limit)
  return { offset, past: value - offset }
}

/** A page swipe turns the page when it went half a page, or was flicked that way; never past the first or last. */
export function pageAfterSwipe(page: number, count: number, dragX: number, velocityX: number, width: number): number {
  'worklet'
  let next = page
  if (dragX < -width / 2 || (dragX < -10 && velocityX < -500)) next = page + 1
  else if (dragX > width / 2 || (dragX > 10 && velocityX > 500)) next = page - 1
  return Math.min(count - 1, Math.max(0, next))
}

type Zoom = { scale: number; x: number; y: number }

/**
 * Where a zoom comes to rest after a pinch: the scale back within fit and `most`, shrunk or grown around `focal` (the
 * point between the fingers, from the screen's centre), and moved back inside the image's edges.
 */
export function settleZoom(
  zoom: Zoom,
  focal: { x: number; y: number },
  fit: { width: number; height: number },
  view: { width: number; height: number },
  most = MAX_SCALE,
): Zoom {
  'worklet'
  const scale = clampScale(zoom.scale, most)
  if (scale <= 1) return { scale: 1, x: 0, y: 0 }
  const x = focalOffset(zoom.x, focal.x, focal.x, zoom.scale, scale)
  const y = focalOffset(zoom.y, focal.y, focal.y, zoom.scale, scale)
  return {
    scale,
    x: clamp(x, panLimit(fit.width, view.width, scale)),
    y: clamp(y, panLimit(fit.height, view.height, scale)),
  }
}

/** A double tap from fit zooms to `scale` with the tapped point (from the screen's centre) kept under the finger. */
export function zoomAt(
  point: { x: number; y: number },
  scale: number,
  fit: { width: number; height: number },
  view: { width: number; height: number },
): Zoom {
  'worklet'
  return {
    scale,
    x: clamp(focalOffset(0, point.x, point.x, 1, scale), panLimit(fit.width, view.width, scale)),
    y: clamp(focalOffset(0, point.y, point.y, 1, scale), panLimit(fit.height, view.height, scale)),
  }
}

/** A downward drag far enough, or flicked fast enough, closes the viewer, as in Photos. */
export function dismisses(dragY: number, velocityY: number, height: number): boolean {
  'worklet'
  return dragY > height * 0.18 || (dragY > 24 && velocityY > 900)
}

/** How much of the black backdrop stays while the image is dragged down: it fades as the drag grows. */
export function backdropOpacity(dragY: number, height: number): number {
  'worklet'
  return Math.max(0.2, 1 - Math.max(0, dragY) / (height * 0.6))
}

/**
 * Where a share or a save gets its file: inline data is written to a file, a web address downloaded, and this phone's
 * own file used as it is.
 */
export function imageSource(uri: string): 'data' | 'remote' | 'local' {
  if (uri.startsWith('data:')) return 'data'
  if (/^https?:/i.test(uri)) return 'remote'
  return 'local'
}

/** The file extension an image saves under, from its data type or its address; PNG when neither says. */
export function imageExtension(uri: string): string {
  const data = /^data:image\/([a-z0-9.+-]+)[;,]/i.exec(uri)?.[1]?.toLowerCase()
  const type = data ?? /\.([a-z0-9]{3,4})(?:[?#]|$)/i.exec(uri)?.[1]?.toLowerCase()
  if (type === 'jpeg' || type === 'jpg') return 'jpg'
  if (type && ['png', 'gif', 'webp', 'heic'].includes(type)) return type
  return 'png'
}
