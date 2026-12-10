/**
 * The window's memory of project icons, outside any component: a tile that mounts again (a header keyed by host, a row
 * moving between lists) draws the image it last drew on its first paint instead of the monogram, and an icon being read
 * again keeps the one already shown until the new one has decoded.
 */

/** How many decoded images are remembered; far more than a window shows. */
const PAINTED_LIMIT = 500

// Images the browser has decoded, oldest first, so a tile can show one at once without waiting for `onLoad`.
const painted = new Set<string>()
// The last image shown per host and project, so a project never borrows another host's icon of the same id.
const shown = new Map<string, string>()
const listeners = new Set<() => void>()
let version = 0

const slot = (host: string, project: string) => `${host}\n${project}`

const changed = () => {
  version++
  for (const listener of listeners) listener()
}

export const subscribeProjectIcons = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Changes whenever an image decodes, for `useSyncExternalStore`. */
export const projectIconsVersion = () => version

export const isPainted = (src: string) => painted.has(src)

/** Records that the browser has decoded `src`, so the next tile showing it skips its monogram and fade. */
export function markPainted(src: string) {
  if (painted.has(src)) return
  painted.add(src)
  if (painted.size > PAINTED_LIMIT) painted.delete(painted.values().next().value!)
  changed()
}

/** The image a project's tile last drew on this host, if any. */
export const lastProjectIcon = (host: string, project: string) => shown.get(slot(host, project)) ?? null

/** Remembers the image a project's tile draws; null when the host says it has none, so the monogram is the truth. */
export function rememberProjectIcon(host: string, project: string, src: string | null) {
  if (src) shown.set(slot(host, project), src)
  else shown.delete(slot(host, project))
}

/**
 * Which image a project's tile draws. `known` is false until the host's icon list has arrived; until then, and while a
 * new image is read or decoded, the last one drawn stays. A project the host says has no image shows its monogram.
 */
export function projectIconSrc({
  host,
  project,
  known,
  hasImage,
  fresh,
}: {
  host: string
  project: string
  known: boolean
  hasImage: boolean
  fresh: string | null
}): string | null {
  const last = lastProjectIcon(host, project)
  if (!known) return last
  if (!hasImage) return null
  if (fresh && (isPainted(fresh) || !last)) return fresh
  return last ?? fresh
}

/** Decodes `src` off screen, so the tile swaps to it in one frame once it is ready. */
export function decodeProjectIcon(src: string) {
  if (painted.has(src) || typeof Image === 'undefined') return
  const image = new Image()
  image.decoding = 'async'
  image.src = src
  image
    .decode()
    .then(() => markPainted(src))
    .catch(() => {})
}
