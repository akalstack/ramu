/**
 * Ramu's design tokens, shared by the desktop (styles.css reads the same numbers) and the phone.
 *
 * - Type: 11 / 12 / 13 chrome / 14 reading / 16 / 20 / 28; on the phone 15.5 titles and 13.5 secondary text. Weights
 *   400, 500 and 600 only; times use tabular numbers.
 * - Spacing: a 4pt grid. Radii: 4 kbd, 6 chip, 8 row and button, 12 pane, strip and approval, 16 composer, 22 sheet.
 * - Rows have fixed heights (`ROW_HEIGHT`) and never grow; a state change swaps the status glyph in place.
 * - Colour: `colorRoles` names what each colour is for. Violet is kept for running and the primary action; amber
 *   only for what needs the person.
 * - Motion: only opacity and transform animate, nothing triggered from the keyboard animates, and the running ring is
 *   the one looping animation (still under Reduce Motion).
 */

import type { ThemeVariant } from './theme'

export const TYPE_SCALE = { micro: 11, caption: 12, control: 13, body: 14, large: 16, heading: 20, hero: 28 } as const
export const PHONE_TYPE = { title: 15.5, secondary: 13.5 } as const
export const FONT_WEIGHTS = { regular: '400', medium: '500', semibold: '600' } as const

export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 } as const

/** The desktop's ladder (apps/web/src/styles.css): chips as pills, rows 10, panes 12, cards and sheets 20, the composer 24. */
export const RADIUS = { kbd: 4, chip: 999, row: 10, pane: 12, card: 20, composer: 24, full: 999 } as const

/** Row heights: sidebar and other navigation, content lists, and a phone list row. */
export const ROW_HEIGHT = { nav: 30, content: 36, phone: 60 } as const

export const MOTION = {
  /** Hover and press. */
  pressMs: 120,
  /** Something entering or leaving. */
  enterMs: 180,
  /** A sheet's spring settles in about this long. */
  sheetMs: 300,
  easing: [0.2, 0.8, 0.2, 1] as const,
  /** One turn of the running ring. */
  spinMs: 900,
} as const
export const MOTION_EASING_CSS = `cubic-bezier(${MOTION.easing.join(', ')})`

/** The five states every thread, check and notification shows with one glyph. */
export const STATUS_KINDS = ['running', 'needs-you', 'failed', 'done', 'idle'] as const
export type StatusKind = (typeof STATUS_KINDS)[number]

/** The redesign's colour roles for one appearance. */
export interface ColorRoles {
  /** Behind navigation: the sidebar and window chrome. */
  window: string
  /** The content pane. */
  surface: string
  /** Controls, menus and the composer above the pane. */
  raised: string
  /** A step below the surface: user messages and inset blocks. */
  sunken: string
  code: string
  text: string
  text2: string
  text3: string
  /** Hairlines, then the stronger line for control edges. */
  line: string
  line2: string
  hover: string
  selected: string
  /** The primary action, and the ink on it. */
  accent: string
  onAccent: string
  /** Running work. */
  run: string
  /** Needs the person. */
  need: string
  ok: string
  bad: string
  runWash: string
  needWash: string
  okWash: string
  badWash: string
}

/** A `#rrggbb` colour with an alpha, as `#rrggbbaa`. */
export const withAlpha = (hex: string, alpha: number) =>
  `${hex}${Math.round(alpha * 255)
    .toString(16)
    .padStart(2, '0')}`

/**
 * Maps a theme appearance onto the roles. A theme keeps its stored roles, so every theme made before the redesign
 * draws with the same hierarchy: canvas is the surface, muted and placeholder are the second and third text, primary
 * is the accent and the theme's accent marks running work.
 */
export function colorRoles({ overlay, colors: c }: ThemeVariant): ColorRoles {
  const dark = overlay === 'white'
  const ink = dark ? '#ffffff' : '#111118'
  return {
    window: c.window,
    surface: c.canvas,
    raised: c.raised,
    sunken: c.bubble,
    code: c.codeBackground,
    text: c.text,
    text2: c.muted,
    text3: c.placeholder,
    line: withAlpha(ink, dark ? 0.07 : 0.08),
    line2: withAlpha(ink, dark ? 0.12 : 0.13),
    hover: withAlpha(ink, dark ? 0.045 : 0.04),
    selected: withAlpha(ink, dark ? 0.075 : 0.06),
    accent: c.primary,
    onAccent: c.primaryInk,
    run: c.accent,
    need: c.warn,
    ok: c.ok,
    bad: c.bad,
    runWash: withAlpha(c.accent, dark ? 0.16 : 0.1),
    needWash: withAlpha(c.warn, dark ? 0.14 : 0.12),
    okWash: withAlpha(c.ok, dark ? 0.1 : 0.08),
    badWash: withAlpha(c.bad, dark ? 0.1 : 0.07),
  }
}

/** The colour a status glyph draws with. */
export function statusColor(roles: Pick<ColorRoles, 'run' | 'need' | 'bad' | 'ok' | 'text3'>, status: StatusKind) {
  return status === 'running'
    ? roles.run
    : status === 'needs-you'
      ? roles.need
      : status === 'failed'
        ? roles.bad
        : status === 'done'
          ? roles.ok
          : roles.text3
}
