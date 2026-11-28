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

export function doubleTapScale(scale: number): number {
  'worklet'
  return scale > 1.01 ? 1 : DOUBLE_TAP_SCALE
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

/** A pinch stops at fit and at the closest zoom, so there is nothing to spring back from when the fingers lift. */
export function clampScale(scale: number): number {
  'worklet'
  return Math.min(MAX_SCALE, Math.max(1, scale))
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
