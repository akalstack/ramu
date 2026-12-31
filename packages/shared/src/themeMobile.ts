import { cardSurface, type ThemeVariant } from './theme'
import { rowMarkColors, sunkenSurface } from './colorRoles'

/** The phone's color roles, named as in `tokens.ts`. Surfaces, text and status come from the theme; fills and lines from its overlay ink. */
export interface MobilePalette {
  window: string
  surface: string
  raised: string
  raised2: string
  sunken: string
  code: string
  fill: string
  /** The desktop's quiet fills (--hover, --selected): a segmented track and a chosen chip. */
  hover: string
  selected: string
  pressed: string
  /** A control at rest that cannot act yet, such as Send with nothing to send (the desktop's `rgb(var(--ink) / 0.08)`). */
  idle: string
  line: string
  line2: string
  text: string
  text2: string
  text3: string
  primary: string
  primaryInk: string
  accent: string
  accentWash: string
  accentSoft: string
  /** Words a find or quote led to in a message. */
  mark: string
  run: string
  runWash: string
  ok: string
  okWash: string
  need: string
  needWash: string
  bad: string
  badWash: string
  /** The softened status colours of a thread row's pull request mark. */
  rowMark: Record<'ok' | 'need' | 'bad', string>
  terminal: string
}

const parts = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = parts(hex)
  return `rgba(${r},${g},${b},${alpha})`
}

/**
 * Maps one appearance of a theme to the phone's palette. Ramu Default keeps its hand-tuned phone palettes; this mapping
 * serves installed themes, so a shared theme reproduces the same surface hierarchy and status colors on a phone.
 */
export function mobilePalette(variant: ThemeVariant): MobilePalette {
  const c = variant.colors
  const ink = variant.overlay === 'white' ? [255, 255, 255] : [17, 17, 24]
  const overlay = (alpha: number) => `rgba(${ink.join(',')},${alpha})`
  const dark = variant.overlay === 'white'
  return {
    window: c.window,
    surface: c.canvas,
    raised: c.raised,
    raised2: cardSurface(variant),
    sunken: sunkenSurface(variant),
    code: c.codeBackground,
    fill: overlay(0.06),
    hover: overlay(dark ? 0.045 : 0.04),
    selected: overlay(dark ? 0.075 : 0.06),
    pressed: overlay(0.1),
    idle: overlay(0.08),
    line: overlay(dark ? 0.07 : 0.08),
    line2: overlay(dark ? 0.12 : 0.13),
    text: c.text,
    text2: c.muted,
    text3: c.placeholder,
    primary: c.primary,
    primaryInk: c.primaryInk,
    accent: c.accent,
    accentWash: rgba(c.accent, 0.1),
    accentSoft: rgba(c.accent, dark ? 0.18 : 0.13),
    mark: rgba(c.accent, dark ? 0.38 : 0.24),
    run: c.accent,
    runWash: rgba(c.accent, dark ? 0.16 : 0.1),
    ok: c.ok,
    okWash: rgba(c.ok, 0.1),
    need: c.warn,
    needWash: rgba(c.warn, dark ? 0.14 : 0.12),
    bad: c.bad,
    badWash: rgba(c.bad, dark ? 0.1 : 0.09),
    rowMark: rowMarkColors(variant),
    terminal: c.codeBackground,
  }
}
