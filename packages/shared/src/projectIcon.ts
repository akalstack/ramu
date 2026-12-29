/**
 * A project's icon: the image the person chose, the one found in its folder, or a monogram tile. The host decides
 * which one shows, so every device draws the same; devices draw the monogram themselves from the project's name.
 */

/** What a project's tile shows. `none` is a monogram because nothing was found; `initials` because the person said so. */
export type ProjectIconSource = 'custom' | 'detected' | 'initials' | 'none'

/** A project's icon as lists see it: which kind, and a key that changes whenever the image does. */
export interface ProjectIconInfo {
  source: ProjectIconSource
  /** Changes with the image, so a device keeps a fetched image until it does. Empty without an image. */
  key: string
  /** The detected file, relative to the project folder; absent for a chosen image or a monogram. */
  path?: string
  /** The image's type, so a device that cannot draw one (an `.ico` on the phone) shows the monogram instead. */
  mime?: ProjectIconMime
}

/** The image itself, read once per key. */
export interface ProjectIconImage {
  key: string
  /** A `data:` URL of the image. */
  src: string
}

/** An image in the project's folder that could be its icon, offered when changing it. */
export interface ProjectIconCandidate {
  path: string
  src: string
}

/** How the person changes a project's icon. */
export type ProjectIconChoice =
  | { kind: 'detected' }
  | { kind: 'initials' }
  /** An image picked on a device: its bytes as base64. */
  | { kind: 'upload'; mime: ProjectIconMime; data: string }
  /** An image in the project's folder, relative to it. */
  | { kind: 'file'; path: string }

export const PROJECT_ICON_MIMES = ['image/svg+xml', 'image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
export type ProjectIconMime = (typeof PROJECT_ICON_MIMES)[number] | 'image/x-icon'

/** The largest image a device may upload as an icon. Devices shrink photos to {@link PROJECT_ICON_UPLOAD_SIDE} first. */
export const PROJECT_ICON_MAX_BYTES = 512 * 1024
/** The side, in pixels, a device scales a picked photo to before uploading it: sharp at the largest tile on a 3x screen. */
export const PROJECT_ICON_UPLOAD_SIDE = 256

const WORD = /[\p{L}\p{N}]+/gu

/**
 * One or two letters for a project's tile: the first letters of its first two words (`lion-parcel` → `LP`,
 * `myApp` → `MA`), else the first letter of its one word. Letters, digits and other scripts all count.
 */
export function projectMonogram(name: string): string {
  const words = (name.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').match(WORD) ?? []).filter(Boolean)
  const first = (word: string | undefined) => (word ? Array.from(word)[0]! : '')
  const letters = words.length > 1 ? first(words[0]) + first(words[1]) : first(words[0])
  return letters ? letters.toLocaleUpperCase() : '#'
}

/** The smallest letters a list row's tile shows, by app: anything smaller can't be read there. */
export const MONOGRAM_LEAST = { desktop: 9, phone: 10 } as const
/** From this width on a tile leads a row and its letters are meant to be read; a smaller one only sits beside a name. */
const READ_FROM = 16

/**
 * The letters a tile `size` wide shows and their font size: in proportion to the tile, and never cut at its edge. Where
 * they are meant to be read they are at least `least`, and one letter stands for two that would not fit at that size.
 */
export function monogramFor(name: string, size: number, least: number): { letters: string; fontSize: number } {
  const letters = projectMonogram(name)
  const [first, second] = Array.from(letters)
  const two = second !== undefined
  const read = size >= READ_FROM
  // Two letters take about 1.6 of their font size across, one about 1.
  const room = size * (two ? 0.55 : 0.7)
  if (read && two && room < least) return monogramFor(first!, size, least)
  const share = two ? 0.4 : 0.5
  return { letters, fontSize: Math.min(Math.max(read ? least : 7, Math.round(size * share)), Math.round(room)) }
}

/** A tile's background and letter colors in one theme. */
export interface TileColors {
  background: string
  foreground: string
}

/**
 * The monogram palette: soft tints with strong letters, chosen to sit with the app's neutral surfaces and pass text
 * contrast in both themes.
 */
export const PROJECT_TILE_COLORS: readonly { light: TileColors; dark: TileColors }[] = [
  { light: { background: '#e9e5ff', foreground: '#4b3bc4' }, dark: { background: '#2f2a57', foreground: '#c9c1ff' } },
  { light: { background: '#dcebff', foreground: '#1f56a8' }, dark: { background: '#1d3354', foreground: '#a9cbff' } },
  { light: { background: '#d8f3ec', foreground: '#106b57' }, dark: { background: '#173f37', foreground: '#97e3cf' } },
  { light: { background: '#e2f4d6', foreground: '#3b6e17' }, dark: { background: '#2a4019', foreground: '#bde49c' } },
  { light: { background: '#fdefd3', foreground: '#8a5300' }, dark: { background: '#4a3414', foreground: '#f6cf87' } },
  { light: { background: '#ffe3dc', foreground: '#a83a1f' }, dark: { background: '#53261c', foreground: '#ffb8a5' } },
  { light: { background: '#fde2ef', foreground: '#a3266a' }, dark: { background: '#4f1d38', foreground: '#ffb3da' } },
  { light: { background: '#e6e9ee', foreground: '#3c4757' }, dark: { background: '#2e343d', foreground: '#c5ceda' } },
]

/** A number for a name, the same on every device: FNV-1a over UTF-16 units, which spreads similar names apart. */
export function stableHash(name: string): number {
  const key = name.trim().toLowerCase()
  let hash = 0x811c9dc5
  for (let index = 0; index < key.length; index++) {
    hash ^= key.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** The palette entry for a project's name: the same name always gets the same color, on every device. */
export const projectTileColor = (name: string): number => stableHash(name) % PROJECT_TILE_COLORS.length
