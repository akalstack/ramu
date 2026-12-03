import { Platform } from 'react-native'
import { Directory, File, Paths } from 'expo-file-system'
import { fromBase64, pictureId, toBase64 } from '@ramu/shared/accountCrypto'
import { themeAssets, type RamuTheme, type ThemeImages } from '@ramu/shared/theme'
import { withReadableBackgrounds, type ThemeBackgrounds } from '@ramu/shared/themeBackdrop'
import { readTones } from './toneSampler'
import type { ThemeIcon, ThemeIcons, ThemeableIcon } from '@ramu/shared/themeIcons'

/**
 * A theme's pictures (backgrounds and icons) kept on this phone, named by the SHA-256 of their bytes so a picture
 * shared by several themes is stored once and a picture whose bytes do not match its name is never used.
 */
export interface ThemePicture {
  /** What an image view loads. */
  uri: string
  /** The document itself for an SVG, which is drawn as shapes rather than loaded as a bitmap. */
  svg?: string
}

const EXTENSION: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
}
const DATA_URL = /^data:(image\/(?:png|jpeg|webp|gif|svg\+xml));base64,([A-Za-z0-9+/=]+)$/

const folder = () => new Directory(Paths.document, 'ramu.theme-pictures')
const memory = new Map<string, ThemePicture | null>()
const listeners = new Set<() => void>()
let version = 0

/** Changes whenever a picture is kept, so views that draw pictures look again. */
export const themePicturesVersion = () => version
export function subscribeThemePictures(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function stored(id: string): ThemePicture | null {
  if (Platform.OS === 'web') return null
  try {
    const dir = folder()
    if (!dir.exists) return null
    for (const extension of Object.values(EXTENSION)) {
      const file = new File(dir, `${id}.${extension}`)
      if (!file.exists) continue
      return extension === 'svg' ? { uri: file.uri, svg: file.textSync() } : { uri: file.uri }
    }
  } catch {
    // An unreadable picture is treated as missing: the theme falls back to its colors or the built-in icon.
  }
  return null
}

/** A kept picture, or null when this phone does not have it. */
export function themePicture(id: string): ThemePicture | null {
  if (!memory.has(id)) memory.set(id, stored(id))
  return memory.get(id) ?? null
}

const decoder = new TextDecoder()

/** Keeps a picture given as a data URL under its id; false when its bytes are not that id's or it is not a picture. */
export function keepThemePicture(id: string, dataUrl: string): boolean {
  if (themePicture(id)) return true
  const match = DATA_URL.exec(dataUrl)
  if (!match) return false
  const bytes = fromBase64(match[2]!)
  if (pictureId(bytes) !== id) return false
  const extension = EXTENSION[match[1]!]!
  const svg = extension === 'svg' ? decoder.decode(bytes) : undefined
  if (svg !== undefined && !/<svg[\s>]/.test(svg)) return false
  let picture: ThemePicture = { uri: dataUrl, ...(svg !== undefined && { svg }) }
  if (Platform.OS !== 'web') {
    try {
      folder().create({ intermediates: true, idempotent: true })
      const file = new File(folder(), `${id}.${extension}`)
      file.write(bytes)
      picture = { uri: file.uri, ...(svg !== undefined && { svg }) }
    } catch {
      // Kept for this session only when the phone cannot write it; the theme still shows until the app restarts.
    }
  }
  memory.set(id, picture)
  version++
  listeners.forEach((listener) => listener())
  return true
}

const MIME = Object.fromEntries(Object.entries(EXTENSION).map(([mime, extension]) => [extension, mime]))

/** A theme's kept pictures as data URLs, for a package that carries them to another device. */
export function themePictureData(theme: RamuTheme): ThemeImages {
  const images: ThemeImages = {}
  for (const id of themeAssets(theme)) {
    const data = pictureData(id)
    if (data) images[id] = data
  }
  return images
}

/** A kept picture's bytes, to sync; null when this phone does not have it. */
export function themePictureBytes(id: string): Uint8Array | null {
  const picture = themePicture(id)
  if (!picture) return null
  if (!picture.uri.startsWith('data:')) return new File(picture.uri).bytesSync()
  return fromBase64(picture.uri.slice(picture.uri.indexOf(',') + 1))
}

function pictureData(id: string): string | null {
  const picture = themePicture(id)
  if (!picture || picture.uri.startsWith('data:')) return picture?.uri ?? null
  const extension = picture.uri.slice(picture.uri.lastIndexOf('.') + 1)
  return `data:${MIME[extension]};base64,${toBase64(new File(picture.uri).bytesSync())}`
}

/**
 * The theme with only the pictures this phone now has: carried ones are kept first, and a background or icon whose
 * picture is missing or does not match is dropped, so the theme falls back to its colors and the built-in icons.
 */
export function keepCarriedPictures(theme: RamuTheme, images: ThemeImages): RamuTheme {
  for (const id of themeAssets(theme)) {
    const data = images[id]
    if (data) keepThemePicture(id, data)
  }
  const backgrounds: ThemeBackgrounds = {}
  for (const [form, backdrop] of Object.entries(theme.backgrounds ?? {}) as [
    keyof ThemeBackgrounds,
    NonNullable<ThemeBackgrounds[keyof ThemeBackgrounds]>,
  ][])
    if (backdrop.source !== 'image' || (backdrop.image && themePicture(backdrop.image))) backgrounds[form] = backdrop
  const icons: ThemeIcons = {}
  for (const [name, icon] of Object.entries(theme.icons ?? {}) as [ThemeableIcon, ThemeIcon][])
    if (themePicture(icon.image)) icons[name] = icon
  const { backgrounds: _backgrounds, icons: _icons, ...rest } = theme
  return {
    ...rest,
    ...(Object.keys(backgrounds).length && { backgrounds }),
    ...(Object.keys(icons).length && { icons }),
  }
}

/**
 * The theme with its phone background's tones read from the picture on this phone, and its panels raised as far as
 * readability over those tones needs. Tones that cannot be read stay as the theme carried them.
 */
export async function withPhoneTones(theme: RamuTheme): Promise<RamuTheme> {
  const backdrop = theme.backgrounds?.phone
  const data = backdrop?.source === 'image' && backdrop.image ? pictureData(backdrop.image) : null
  if (!backdrop) return withReadableBackgrounds(theme)
  const tones = data ? await readTones(data, backdrop.blur) : null
  return withReadableBackgrounds(
    tones ? { ...theme, backgrounds: { ...theme.backgrounds, phone: { ...backdrop, tones } } } : theme,
  )
}
