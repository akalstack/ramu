import { useSyncExternalStore } from 'react'
import { sha256Hex } from '@ramu/shared/sha256'
import { THEME_IMAGE_MAX_BYTES, themeAssets, type RamuTheme, type ThemeImages } from '@ramu/shared/theme'
import type { ThemeIcon, ThemeIcons, ThemeableIcon } from '@ramu/shared/themeIcons'
import {
  BACKDROP_FORMS,
  type ThemeBackgrounds,
  panelColor,
  readableBackdrop,
  sampleTones,
  type ThemeBackdrop,
} from '@ramu/shared/themeBackdrop'
import type { ResolvedAppearance } from '../appearance'

/**
 * Draws a theme's desktop background: a picture layer behind the app, or the desktop itself through a see-through
 * window, with the sidebar and work area drawn partly see-through over it. Pictures stay on this computer and are
 * named by the hash of their bytes; the desktop shell keeps them, and a page without the shell keeps them in memory.
 */

const shell = typeof window !== 'undefined' ? window.ramu?.backdrop : undefined
const memory = new Map<string, string>()
const loaded = new Map<string, string>()
const requested = new Set<string>()
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

/** Whether this window can show the desktop behind it. */
export const canSeeThrough = () => !!shell?.seeThrough

const reduceTransparency = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-transparency: reduce)').matches

/** A kept picture as a data URL, once it has loaded; loading starts on the first ask. */
export function backdropImage(id: string): string | undefined {
  const found = loaded.get(id) ?? memory.get(id)
  if (found || requested.has(id)) return found
  requested.add(id)
  void shell
    ?.readImage(id)
    .then((data) => {
      if (!data) return
      loaded.set(id, data)
      emit()
    })
    .catch(() => undefined)
  return undefined
}

export const useBackdropImage = (id: string | undefined) =>
  useSyncExternalStore(subscribeBackdropImages, () => (id ? backdropImage(id) : undefined))

export function subscribeBackdropImages(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Keeps a picture and returns its id: its bytes' SHA-256, the same on every device. */
export async function keepBackdropImage(dataUrl: string): Promise<string> {
  const id = shell ? await shell.saveImage(dataUrl) : await memoryId(dataUrl)
  loaded.set(id, dataUrl)
  if (!shell) memory.set(id, dataUrl)
  emit()
  return id
}

async function memoryId(dataUrl: string) {
  const bytes = Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) => c.charCodeAt(0))
  return sha256Hex(bytes)
}

/** The pictures a theme uses that this computer has, to carry in an exported file. */
export async function themeImagesFor(theme: RamuTheme): Promise<ThemeImages> {
  const found: ThemeImages = {}
  for (const id of themeAssets(theme)) {
    const data = loaded.get(id) ?? memory.get(id) ?? (await shell?.readImage(id).catch(() => null))
    if (data) found[id] = data
  }
  return found
}

/** Keeps a carried picture and reports whether its bytes are the ones the theme names. */
async function keepCarried(id: string, images: ThemeImages): Promise<string | null> {
  const data = images[id] ?? backdropImage(id)
  if (!data) return null
  try {
    return (await keepBackdropImage(data)) === id ? data : null
  } catch {
    return null
  }
}

/**
 * Keeps the pictures an imported theme carries and samples its backgrounds here. A picture whose bytes do not match
 * the id the theme names, or that is missing, drops that background or icon, so a file can never point a theme at
 * something else.
 */
export async function keepImportedPictures(theme: RamuTheme, images: ThemeImages): Promise<RamuTheme> {
  const backgrounds: ThemeBackgrounds = {}
  for (const form of BACKDROP_FORMS) {
    const backdrop = theme.backgrounds?.[form]
    if (!backdrop) continue
    if (backdrop.source !== 'image' || !backdrop.image) {
      backgrounds[form] = backdrop
      continue
    }
    const data = await keepCarried(backdrop.image, images)
    if (data) backgrounds[form] = await sampleBackdrop(backdrop, data).catch(() => backdrop)
  }
  const icons: ThemeIcons = {}
  for (const [name, icon] of Object.entries(theme.icons ?? {}) as [ThemeableIcon, ThemeIcon][])
    if (await keepCarried(icon.image, images)) icons[name] = icon
  const { backgrounds: _backgrounds, icons: _icons, ...rest } = theme
  return {
    ...rest,
    ...(Object.keys(backgrounds).length && { backgrounds }),
    ...(Object.keys(icons).length && { icons }),
  }
}

/** The longest edge a picture is kept at: sharp on a 4K screen and still small enough to sync. */
const MAX_EDGE = 3840
const SAMPLE_EDGE = 48

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This picture cannot be read.')
  return { canvas, context }
}

/** The darkest and lightest colors a picture shows once blurred the way it will be drawn. */
export function tonesOf(image: CanvasImageSource & { width: number; height: number }, blur = 0): [string, string] {
  const scale = SAMPLE_EDGE / Math.max(image.width, image.height)
  const { context } = canvasOf(
    Math.max(1, Math.round(image.width * scale)),
    Math.max(1, Math.round(image.height * scale)),
  )
  if (blur) context.filter = `blur(${Math.max(1, blur * scale)}px)`
  context.drawImage(image, 0, 0, context.canvas.width, context.canvas.height)
  return sampleTones(context.getImageData(0, 0, context.canvas.width, context.canvas.height).data)
}

async function decode(source: Blob | string) {
  const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source
  return createImageBitmap(blob)
}

/** Samples a kept or imported picture again, so readability never depends on tones another device reported. */
export async function sampleBackdrop(backdrop: ThemeBackdrop, data: string): Promise<ThemeBackdrop> {
  const bitmap = await decode(data)
  try {
    return { ...backdrop, tones: tonesOf(bitmap, backdrop.blur) }
  } finally {
    bitmap.close()
  }
}

/**
 * Reads a picture the person chose, shrinks it to a size worth keeping and returns it with its tones. Only the decoded
 * pixels are kept, so whatever else the file carried (location, comments) is dropped.
 */
export async function preparePicture(file: Blob): Promise<{ dataUrl: string; tones: [string, string] }> {
  const bitmap = await decode(file).catch(() => {
    throw new Error('This picture cannot be read.')
  })
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const { canvas, context } = canvasOf(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale))
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    let dataUrl = ''
    for (const quality of [0.86, 0.74, 0.6]) {
      dataUrl = canvas.toDataURL('image/webp', quality)
      if (dataUrl.length * 0.75 <= THEME_IMAGE_MAX_BYTES) break
    }
    if (dataUrl.length * 0.75 > THEME_IMAGE_MAX_BYTES) throw new Error('This picture is too large.')
    return { dataUrl, tones: tonesOf(bitmap) }
  } finally {
    bitmap.close()
  }
}

/** A theme's desktop background as it can be drawn here in one appearance, or null for solid colors. */
export function drawnBackdrop(theme: RamuTheme, appearance: ResolvedAppearance): ThemeBackdrop | null {
  const backdrop = theme.backgrounds?.desktop
  if (!backdrop || reduceTransparency()) return null
  if (backdrop.source === 'window' && !canSeeThrough()) return null
  // A picture still loading, or not on this computer yet (a theme synced from another device), leaves the solid theme.
  if (backdrop.source === 'image' && !(backdrop.image && backdropImage(backdrop.image))) return null
  // Panels never drop below the readable limit for the appearance on screen, whatever the stored numbers say.
  return readableBackdrop(backdrop, theme[appearance])
}

let layer: HTMLDivElement | null = null
let drawnOn: HTMLElement | null = null
let seeThrough = false
const PROPERTIES = ['--backdrop-tint', '--backdrop-canvas', '--backdrop-code']

function clearBackdrop() {
  if (drawnOn) {
    delete drawnOn.dataset.backdrop
    for (const name of PROPERTIES) drawnOn.style.removeProperty(name)
    drawnOn = null
  }
  layer?.remove()
  layer = null
  setSeeThrough(false)
}

function setSeeThrough(on: boolean) {
  if (on === seeThrough) return
  seeThrough = on
  shell?.setSeeThrough(on)
}

/** Writes the background onto the page, or clears it. */
export function applyBackdrop(root: HTMLElement, theme: RamuTheme, appearance: ResolvedAppearance) {
  const backdrop = drawnBackdrop(theme, appearance)
  const image = backdrop?.source === 'image' && backdrop.image ? backdropImage(backdrop.image) : undefined
  // A picture that has not loaded yet shows the solid theme rather than an empty frame.
  if (!backdrop || (backdrop.source === 'image' && !image)) {
    clearBackdrop()
    return
  }
  const variant = theme[appearance]
  const { dim, panels } = backdrop
  // Tinting toward the window color twice is one tint of the combined strength.
  const tint = 1 - (1 - dim) * (1 - panels.sidebar)
  drawnOn = root
  root.dataset.backdrop = backdrop.source
  root.style.setProperty('--backdrop-tint', `${Math.round(tint * 100)}%`)
  root.style.setProperty('--backdrop-canvas', panelColor(variant, 'canvas', panels.canvas))
  root.style.setProperty('--backdrop-code', panelColor(variant, 'code', panels.code))
  setSeeThrough(backdrop.source === 'window')
  if (!layer) {
    layer = document.createElement('div')
    layer.className = 'theme-backdrop'
    layer.setAttribute('aria-hidden', 'true')
    layer.append(document.createElement('div'))
    document.body.prepend(layer)
  }
  const picture = layer.firstElementChild as HTMLDivElement
  picture.className = 'theme-backdrop-image'
  picture.style.backgroundImage = image ? `url("${image}")` : ''
  picture.style.backgroundSize = backdrop.fit === 'tile' ? 'auto' : backdrop.fit
  picture.style.backgroundRepeat = backdrop.fit === 'tile' ? 'repeat' : 'no-repeat'
  picture.style.backgroundPosition = `${backdrop.focus[0] * 100}% ${backdrop.focus[1] * 100}%`
  picture.style.setProperty('--backdrop-blur', `${backdrop.blur}px`)
}
