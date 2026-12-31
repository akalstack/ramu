/**
 * Ramu's theme model: one versioned set of semantic color roles per appearance. Colors are explicit hex values only, so
 * a theme can be validated, compared and shared as data; layout, geometry and behavior are not themeable.
 */

import { contrastRatio, mixColors } from './color'
import { sha256Hex } from './sha256'
import { bubbleText, colorRoles, rowMarkColors } from './colorRoles'
import {
  BACKDROP_FORMS,
  BACKDROP_IMAGE_ID,
  backdropImages,
  canonicalBackgrounds,
  parseBackgrounds,
  type ThemeBackgrounds,
} from './themeBackdrop'
import { canonicalStyle, parseStyle, type ThemeStyle } from './themeStyle'
import {
  THEMEABLE_ICONS,
  THEME_ICON_MAX_BYTES,
  canonicalIcons,
  iconImages,
  parseIcons,
  type ThemeIcons,
} from './themeIcons'
import { isZip, readZip, writeZip } from './zipStore'

export { contrastRatio, mixColors }

export const THEME_SCHEMA_VERSION = 1

export const THEME_ROLES = [
  'window',
  'canvas',
  'raised',
  'subtle',
  'bubble',
  'codeBackground',
  'text',
  'textBody',
  'soft',
  'muted',
  'placeholder',
  'primary',
  'primaryHover',
  'primaryInk',
  'accent',
  'ok',
  'warn',
  'bad',
] as const
export type ThemeRole = (typeof THEME_ROLES)[number]

/** One appearance. `overlay` is the ink that translucent fills and lines are drawn with: white on dark, black on light. */
export interface ThemeVariant {
  overlay: 'white' | 'black'
  colors: Record<ThemeRole, string>
}

export interface RamuTheme {
  schema: typeof THEME_SCHEMA_VERSION
  id: string
  name: string
  light: ThemeVariant
  dark: ThemeVariant
  /** Optional pictures or a see-through window behind the panels, one per form factor. Older apps ignore them. */
  backgrounds?: ThemeBackgrounds
  /** Optional fonts, icon style and logo tint. Older apps ignore them. */
  style?: ThemeStyle
  /** Optional pictures that replace app icons by name. Older apps ignore them. */
  icons?: ThemeIcons
}

export const DEFAULT_DARK: ThemeVariant = {
  overlay: 'white',
  colors: {
    window: '#09090b',
    canvas: '#111113',
    raised: '#18181b',
    subtle: '#18181b',
    bubble: '#0c0c0e',
    codeBackground: '#0c0c0f',
    text: '#e6e6ea',
    textBody: '#e6e6ea',
    soft: '#a0a0a8',
    muted: '#a0a0a8',
    placeholder: '#8e8e98',
    primary: '#6a58e8',
    primaryHover: '#5d4be0',
    primaryInk: '#ffffff',
    accent: '#9d90ff',
    ok: '#4cc77a',
    warn: '#f2b149',
    bad: '#ff6f66',
  },
}

export const DEFAULT_LIGHT: ThemeVariant = {
  overlay: 'black',
  colors: {
    window: '#f3f3f5',
    canvas: '#ffffff',
    raised: '#ffffff',
    subtle: '#f3f3f5',
    bubble: '#f6f6f8',
    codeBackground: '#f4f4f7',
    text: '#111118',
    textBody: '#111118',
    soft: '#50505a',
    muted: '#50505a',
    placeholder: '#66666f',
    primary: '#5b47e6',
    primaryHover: '#4f3bd9',
    primaryInk: '#ffffff',
    accent: '#5b47e6',
    ok: '#1a7f45',
    warn: '#a15f00',
    bad: '#c8312b',
  },
}

export const DEFAULT_THEME: RamuTheme = {
  schema: THEME_SCHEMA_VERSION,
  id: 'ramu-default',
  name: 'Ramu Default',
  light: DEFAULT_LIGHT,
  dark: DEFAULT_DARK,
}

const HEX = /^#[0-9a-f]{6}$/
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/

/** Pairs that must stay readable: a role drawn on a surface, with the lowest acceptable WCAG contrast ratio. */
export const READABILITY_CHECKS: { role: ThemeRole; on: ThemeRole; min: number }[] = [
  { role: 'text', on: 'canvas', min: 7 },
  { role: 'textBody', on: 'canvas', min: 4.5 },
  { role: 'textBody', on: 'bubble', min: 4.5 },
  { role: 'text', on: 'window', min: 4.5 },
  { role: 'soft', on: 'canvas', min: 4.5 },
  { role: 'muted', on: 'canvas', min: 4.5 },
  { role: 'muted', on: 'window', min: 3 },
  { role: 'placeholder', on: 'canvas', min: 3 },
  { role: 'primaryInk', on: 'primary', min: 4.5 },
  { role: 'accent', on: 'canvas', min: 4.5 },
  { role: 'ok', on: 'canvas', min: 3 },
  { role: 'warn', on: 'canvas', min: 3 },
  { role: 'bad', on: 'canvas', min: 3 },
]

/** Status colors that must stay tellable apart, so an error never reads as success or a warning as done. */
const STATUS_PAIRS: [ThemeRole, ThemeRole][] = [
  ['ok', 'warn'],
  ['ok', 'bad'],
  ['warn', 'bad'],
]
const MIN_STATUS_DISTANCE = 60

function colorDistance(a: string, b: string) {
  const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)]
  return Math.hypot(((x >> 16) & 255) - ((y >> 16) & 255), ((x >> 8) & 255) - ((y >> 8) & 255), (x & 255) - (y & 255))
}

export interface ThemeIssue {
  variant: 'light' | 'dark'
  role: ThemeRole
  message: string
}

/** Readability failures of one variant. A theme with any issue stays a draft: it can be edited but not kept or shared. */
export function checkVariant(variant: ThemeVariant, name: 'light' | 'dark'): ThemeIssue[] {
  const issues: ThemeIssue[] = []
  for (const { role, on, min } of READABILITY_CHECKS) {
    const ratio = contrastRatio(variant.colors[role], variant.colors[on])
    if (ratio < min)
      issues.push({ variant: name, role, message: `${role} on ${on} is ${ratio.toFixed(1)}:1; it needs ${min}:1.` })
  }
  for (const [first, second] of STATUS_PAIRS)
    if (colorDistance(variant.colors[first], variant.colors[second]) < MIN_STATUS_DISTANCE)
      issues.push({ variant: name, role: second, message: `${first} and ${second} look too alike to tell apart.` })
  return issues
}

/** Readability of the colors. Backgrounds need no check here: they are drawn as solid as each appearance needs. */
export const checkTheme = (theme: RamuTheme): ThemeIssue[] => [
  ...checkVariant(theme.light, 'light'),
  ...checkVariant(theme.dark, 'dark'),
]

export type ParsedTheme = { ok: true; theme: RamuTheme } | { ok: false; error: string }

function parseVariant(value: unknown, label: string): ThemeVariant | string {
  if (!value || typeof value !== 'object') return `${label} is missing.`
  const { overlay, colors } = value as Record<string, unknown>
  if (overlay !== 'white' && overlay !== 'black') return `${label}.overlay must be "white" or "black".`
  if (!colors || typeof colors !== 'object') return `${label}.colors is missing.`
  const found = colors as Record<string, unknown>
  const result = {} as Record<ThemeRole, string>
  for (const role of THEME_ROLES) {
    const color = found[role]
    if (typeof color !== 'string' || !HEX.test(color.toLowerCase()))
      return `${label}.colors.${role} must be a #rrggbb color.`
    result[role] = color.toLowerCase()
  }
  return { overlay, colors: result }
}

/**
 * Validates untrusted theme data. Only the declared fields are read, so unknown or executable-looking fields are
 * dropped rather than interpreted. Readability is checked separately by `checkTheme`.
 */
export function parseTheme(value: unknown): ParsedTheme {
  if (!value || typeof value !== 'object') return { ok: false, error: 'A theme must be an object.' }
  const { schema, id, name, light, dark, backgrounds, style, icons } = value as Record<string, unknown>
  if (schema !== THEME_SCHEMA_VERSION) return { ok: false, error: `Unsupported theme version ${String(schema)}.` }
  if (typeof id !== 'string' || !ID.test(id))
    return { ok: false, error: 'The theme id must be lowercase letters, digits and hyphens.' }
  if (typeof name !== 'string' || !name.trim() || name.length > 80)
    return { ok: false, error: 'The theme needs a name of up to 80 characters.' }
  const parsedLight = parseVariant(light, 'light')
  if (typeof parsedLight === 'string') return { ok: false, error: parsedLight }
  const parsedDark = parseVariant(dark, 'dark')
  if (typeof parsedDark === 'string') return { ok: false, error: parsedDark }
  const parsedBackgrounds = parseBackgrounds(backgrounds)
  const parsedStyle = parseStyle(style)
  const parsedIcons = parseIcons(icons)
  return {
    ok: true,
    theme: {
      schema,
      id,
      name: name.trim(),
      light: parsedLight,
      dark: parsedDark,
      ...(parsedBackgrounds && { backgrounds: parsedBackgrounds }),
      ...(parsedStyle && { style: parsedStyle }),
      ...(parsedIcons && { icons: parsedIcons }),
    },
  }
}

/** Stable JSON: fixed key order, so equal themes serialize (and hash) identically. */
export function canonicalTheme(theme: RamuTheme): string {
  const variant = (v: ThemeVariant) => ({
    overlay: v.overlay,
    colors: Object.fromEntries(THEME_ROLES.map((r) => [r, v.colors[r]])),
  })
  return JSON.stringify({
    schema: theme.schema,
    id: theme.id,
    name: theme.name,
    light: variant(theme.light),
    dark: variant(theme.dark),
    // Absent rather than empty, so a theme without backgrounds keeps the digest it always had.
    ...(theme.backgrounds && { backgrounds: canonicalBackgrounds(theme.backgrounds) }),
    ...(canonicalStyle(theme.style) && { style: canonicalStyle(theme.style) }),
    ...(theme.icons && Object.keys(theme.icons).length && { icons: canonicalIcons(theme.icons) }),
  })
}

/** Content digest that detects changes; it does not authenticate who made the theme. */
export async function themeDigest(theme: RamuTheme): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalTheme(theme))
  // React Native's engine has no SubtleCrypto; the portable fallback gives the same digest.
  if (typeof crypto === 'undefined' || !crypto.subtle) return sha256Hex(bytes)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The card surface, a step between the page and raised controls. It is derived rather than a role, so every existing
 * theme and shared file gets a matching one. Light themes tint from `subtle`, because their raised surface is the page.
 */
export function cardSurface({ overlay, colors: c }: ThemeVariant): string {
  return overlay === 'white' ? mixColors(c.canvas, c.raised, 0.5) : mixColors(c.raised, c.subtle, 0.6)
}

/**
 * The CSS custom properties (styles.css `:root`) a variant sets; the rest derive from them. Names follow the colour
 * roles in `tokens.ts`: surface, text-2 and text-3, run and need.
 */
export function themeCssVariables(variant: ThemeVariant, style?: ThemeStyle): Record<string, string> {
  const c = variant.colors
  const roles = colorRoles(variant)
  const onBubble = bubbleText(variant)
  const marks = rowMarkColors(variant)
  return {
    '--window': roles.window,
    '--surface': roles.surface,
    '--raised': roles.raised,
    '--raised-2': cardSurface(variant),
    '--subtle': c.subtle,
    '--sunken': roles.sunken,
    '--msg-bubble': c.bubble,
    '--msg-bubble-text-2': onBubble.text2,
    '--msg-bubble-text-3': onBubble.text3,
    '--code-bg': roles.code,
    '--text': roles.text,
    '--text-2': roles.text2,
    '--text-3': roles.text3,
    '--primary': roles.accent,
    '--primary-hover': c.primaryHover,
    '--primary-ink': roles.onAccent,
    '--accent': c.accent,
    '--run': roles.run,
    '--need': roles.need,
    '--ok': roles.ok,
    '--bad': roles.bad,
    '--row-need': marks.need,
    '--row-ok': marks.ok,
    '--row-bad': marks.bad,
    '--brand-mark': style?.logoTint === 'accent' ? c.accent : c.textBody,
    '--run-wash': roles.runWash,
    '--need-wash': roles.needWash,
    '--ok-wash': roles.okWash,
    '--bad-wash': roles.badWash,
    '--ink': variant.overlay === 'white' ? '255 255 255' : '17 17 24',
  }
}

export const THEME_FILE_EXTENSION = '.ramu-theme.json'
/** Pasted or opened theme text is refused above this size, so a hostile file can't stall the parser. */
export const THEME_FILE_MAX_BYTES = 64 * 1024
/** One background picture, stored and carried as a data URL. */
export const THEME_IMAGE_MAX_BYTES = 6 * 1024 * 1024

/** Where an agent's theme card keeps a picture: an image attachment on its host, or an inline data URL (SVG icons). */
export type ThemeAssetSources = Record<string, { attachment: string } | { data: string }>

/** Background pictures carried in a theme file, by the SHA-256 of their bytes. */
export type ThemeImages = Record<string, string>

/** The portable text of a theme: readable JSON with a digest of its canonical data. Pictures travel in a package. */
export async function exportThemeFile(theme: RamuTheme): Promise<string> {
  return JSON.stringify({ ...JSON.parse(canonicalTheme(theme)), digest: await themeDigest(theme) }, null, 2)
}

export type ImportedTheme =
  | { ok: true; theme: RamuTheme; issues: ThemeIssue[]; digest: string; edited: boolean; images: ThemeImages }
  | { ok: false; error: string }

/** All of a theme's icon pictures together; a full set of small icons fits well within it. */
const ICONS_MAX_BYTES = 8 * 1024 * 1024
/** The largest theme file accepted: its colors, one picture for each form factor and its icons. */
const maxFileBytes = THEME_FILE_MAX_BYTES + BACKDROP_FORMS.length * THEME_IMAGE_MAX_BYTES + ICONS_MAX_BYTES

/** Every picture a theme uses: its backgrounds' and its icons'. */
export const themeAssets = (theme: RamuTheme): string[] => [
  ...new Set([...backdropImages(theme.backgrounds), ...iconImages(theme.icons)]),
]
const ASSET_DATA_URL = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/]+=*$/

/** Reads parsed theme data and the pictures offered with it, keeping only pictures the theme uses. */
async function readThemeData(raw: unknown, offered: Record<string, unknown>): Promise<ImportedTheme> {
  const parsed = parseTheme(raw)
  if (!parsed.ok) return parsed
  const digest = await themeDigest(parsed.theme)
  const declared = (raw as { digest?: unknown }).digest
  // Pictures are kept only when the theme uses them and they are plain image data; the device checks each hash on save.
  const images: ThemeImages = {}
  const icons = new Set(iconImages(parsed.theme.icons))
  for (const id of themeAssets(parsed.theme)) {
    const data = offered[id]
    const limit =
      (icons.has(id) && !backdropImages(parsed.theme.backgrounds).includes(id)
        ? THEME_ICON_MAX_BYTES
        : THEME_IMAGE_MAX_BYTES) * 1.4
    if (BACKDROP_IMAGE_ID.test(id) && typeof data === 'string' && data.length <= limit && ASSET_DATA_URL.test(data))
      images[id] = data
  }
  return {
    ok: true,
    theme: parsed.theme,
    images,
    issues: checkTheme(parsed.theme),
    digest,
    edited: typeof declared === 'string' && declared !== digest,
  }
}

/**
 * Reads a shared theme without changing it. `edited` is true when the file carries a digest that no longer matches
 * its colors; the digest detects changes, it does not prove who made the theme.
 */
export async function importThemeFile(text: string): Promise<ImportedTheme> {
  if (new TextEncoder().encode(text).length > maxFileBytes) return { ok: false, error: 'This theme file is too large.' }
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'This is not a theme file.' }
  }
  return readThemeData(raw, {})
}

/** A theme package: `theme.json` and its pictures, for themes that carry more than colors. */
export const THEME_PACKAGE_EXTENSION = '.ramu-theme'
const PICTURE_TYPES = { webp: 'webp', png: 'png', jpg: 'jpeg', gif: 'gif', svg: 'svg+xml' } as const
const EXTENSIONS: Record<string, keyof typeof PICTURE_TYPES> = {
  webp: 'webp',
  png: 'png',
  jpeg: 'jpg',
  gif: 'gif',
  'svg+xml': 'svg',
}
const PICTURE_ENTRY = /^(?:pictures|icons)\/([0-9a-f]{64})\.(webp|png|jpg|gif|svg)$/

function toBase64(bytes: Uint8Array) {
  let text = ''
  for (let index = 0; index < bytes.length; index += 0x8000)
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000))
  return btoa(text)
}
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** Whether a theme needs a package to travel whole, rather than a JSON file. */
export const themeHasAssets = (theme: RamuTheme) => themeAssets(theme).length > 0

/** The theme as a package: its canonical JSON with digest, and each picture it uses as its own file. */
export async function exportThemePackage(theme: RamuTheme, images: ThemeImages = {}): Promise<Uint8Array> {
  const entries: Record<string, Uint8Array> = {
    'theme.json': new TextEncoder().encode(
      JSON.stringify({ ...JSON.parse(canonicalTheme(theme)), digest: await themeDigest(theme) }, null, 2),
    ),
  }
  const pictures = new Set(backdropImages(theme.backgrounds))
  for (const id of themeAssets(theme)) {
    const match = images[id] ? /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,(.+)$/.exec(images[id]) : null
    if (match)
      entries[`${pictures.has(id) ? 'pictures' : 'icons'}/${id}.${EXTENSIONS[match[1]!]}`] = fromBase64(match[2]!)
  }
  return writeZip(entries)
}

/** Reads a theme package, or a JSON theme file given as bytes. */
export async function importThemeBytes(bytes: Uint8Array): Promise<ImportedTheme> {
  if (bytes.length > maxFileBytes) return { ok: false, error: 'This theme file is too large.' }
  if (!isZip(bytes)) {
    try {
      return await importThemeFile(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
      return { ok: false, error: 'This is not a theme file.' }
    }
  }
  let entries: Record<string, Uint8Array>
  try {
    entries = readZip(bytes, {
      maxEntries: 1 + BACKDROP_FORMS.length + THEMEABLE_ICONS.length,
      maxEntry: THEME_IMAGE_MAX_BYTES,
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'This is not a theme package.' }
  }
  return readThemeEntries(entries)
}

/**
 * Reads a theme laid out as a package is: `theme.json` beside `pictures/<sha256>.<ext>` and `icons/<sha256>.<ext>`.
 */
export async function readThemeEntries(entries: Record<string, Uint8Array>): Promise<ImportedTheme> {
  const json = entries['theme.json']
  if (!json || json.length > THEME_FILE_MAX_BYTES) return { ok: false, error: 'This is not a theme package.' }
  let raw: unknown
  try {
    raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json))
  } catch {
    return { ok: false, error: 'This is not a theme package.' }
  }
  const offered: Record<string, string> = {}
  for (const [name, data] of Object.entries(entries)) {
    const match = PICTURE_ENTRY.exec(name)
    if (match)
      offered[match[1]!] =
        `data:image/${PICTURE_TYPES[match[2] as keyof typeof PICTURE_TYPES]};base64,${toBase64(data)}`
  }
  return readThemeData(raw, offered)
}
