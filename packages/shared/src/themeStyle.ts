/**
 * The parts of a theme beyond color: fonts, how icons are drawn and the logo's tint. Fonts are names of fonts installed
 * on the device, tried before Ramu's own, so a theme naming a font this device lacks still reads in the default. The
 * logo's shape never changes; only its color follows the theme.
 */

export interface ThemeStyle {
  /** Interface font family name. The device's own font choice wins when it names one. */
  font?: string
  /** Font family name for code, the terminal and the editor. */
  codeFont?: string
  iconWeight?: 'thin' | 'regular' | 'bold'
  /** `soft` rounds icons and fills their shapes faintly; `sharp` gives them square ends and corners. */
  iconShape?: 'classic' | 'soft' | 'sharp'
  /** `accent` draws quiet icons in the accent color instead of the muted text color. */
  iconTint?: 'muted' | 'accent'
  logoTint?: 'text' | 'accent'
}

/** A family name only: letters, digits, spaces and hyphens, so it can never close the CSS value it is written into. */
export const FONT_NAME = /^[A-Za-z0-9][A-Za-z0-9 -]{0,59}$/

export const SANS_STACK = "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif"
export const MONO_STACK = "'SF Mono', Menlo, 'Geist Mono Variable', ui-monospace, monospace"

/** The CSS font stack for a theme's font name, falling back to `stack` when it is missing on this device. */
export const fontStack = (name: string | undefined, stack: string) => (name ? `'${name}', ${stack}` : stack)

const pick = <T extends string>(value: unknown, allowed: readonly T[]): T | undefined =>
  allowed.find((entry) => entry === value)

const fontName = (value: unknown) =>
  typeof value === 'string' && FONT_NAME.test(value.trim()) ? value.trim().replace(/\s+/g, ' ') : undefined

/** Reads untrusted style data; fields that are not recognised or not safe are dropped. */
export function parseStyle(value: unknown): ThemeStyle | undefined {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const style: ThemeStyle = {
    font: fontName(raw.font),
    codeFont: fontName(raw.codeFont),
    iconWeight: pick(raw.iconWeight, ['thin', 'regular', 'bold'] as const),
    iconShape: pick(raw.iconShape, ['classic', 'soft', 'sharp'] as const),
    iconTint: pick(raw.iconTint, ['muted', 'accent'] as const),
    logoTint: pick(raw.logoTint, ['text', 'accent'] as const),
  }
  return canonicalStyle(style)
}

/** Fixed key order with unset and default fields left out, so an unstyled theme keeps its old digest. */
export function canonicalStyle(style: ThemeStyle | undefined): ThemeStyle | undefined {
  if (!style) return undefined
  const found: ThemeStyle = {}
  if (style.font) found.font = style.font
  if (style.codeFont) found.codeFont = style.codeFont
  if (style.iconWeight && style.iconWeight !== 'regular') found.iconWeight = style.iconWeight
  if (style.iconShape && style.iconShape !== 'classic') found.iconShape = style.iconShape
  if (style.iconTint && style.iconTint !== 'muted') found.iconTint = style.iconTint
  if (style.logoTint && style.logoTint !== 'text') found.logoTint = style.logoTint
  return Object.keys(found).length ? found : undefined
}
