/**
 * Ramu's design tokens, shared by the desktop (styles.css reads the same numbers) and the phone.
 *
 * - Type: 11 / 12 / 13 chrome / 14 reading / 16 / 20 / 28; on the phone 15 row titles and 13 secondary text. Weights
 *   400, 500 and 600 only; times use tabular numbers.
 * - Type roles, the same on both: a page title is 20 (34 for the phone's large titles), a section title 16 (17), reading
 *   text 14 (15), a card or row title 13 over a 12 second line and meta (the phone's list rows 15 over 13). A title
 *   inside a card is at most reading size and one step above the line under it; weight, not size, sets it apart.
 * - Spacing: a 4pt grid. Radii: 4 kbd, 6 chip, 8 row and button, 12 pane, strip and approval, 16 composer, 22 sheet.
 * - Rows have fixed heights (`ROW_HEIGHT`) and never grow; a state change swaps the status glyph in place.
 * - Colour: `colorRoles` names what each colour is for. Violet is kept for running and the primary action; amber
 *   only for what needs the person.
 * - Motion: only opacity and transform animate, nothing triggered from the keyboard animates, and the running ring is
 *   the one looping animation (still under Reduce Motion).
 */

export const TYPE_SCALE = { micro: 11, caption: 12, control: 13, body: 14, large: 16, heading: 20, hero: 28 } as const
export const PHONE_TYPE = { title: 15, secondary: 13 } as const
export const FONT_WEIGHTS = { regular: '400', medium: '500', semibold: '600' } as const

export const SPACE = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32 } as const

/** The desktop's ladder (apps/web/src/styles.css): chips 8, rows 10, panes 12, cards and sheets 20, the composer 24. */
/**
 * Corners. `control` is an ordinary button's, field's or select's corner, the same 8 as a chip-sized badge or menu row.
 * `full` makes a capsule or circle, kept for what is round by identity: floating controls, chips and status pills, the
 * message box's round buttons, tab pills and the search field. Toasts and banners take `pane`.
 */
export const RADIUS = {
  kbd: 4,
  chip: 8,
  row: 10,
  pane: 12,
  card: 20,
  composer: 24,
  full: 999,
  control: 8,
} as const

/** Row heights: sidebar and other navigation, content lists, and a phone list row. */
export const ROW_HEIGHT = { nav: 30, content: 36, phone: 60 } as const
/** Between a phone row's title and its second line, on every list, so rows with no line between them read apart. */
export const ROW_LINE_GAP = 4

export const MOTION = {
  /** Hover and press. */
  pressMs: 120,
  /** Something entering or leaving. */
  enterMs: 180,
  /** A dialog's closing: a little quicker than `enterMs`, and evenly eased so the eye can follow it out. */
  dialogOutMs: 150,
  /** A sheet's spring settles in about this long. */
  sheetMs: 300,
  easing: [0.2, 0.8, 0.2, 1] as const,
  /** The desktop's spring for what moves from one place to another, and its shorter time when something leaves. */
  springMs: 340,
  springOutMs: 260,
  /** The spring (damping 0.86, 23 rad/s) sampled at even steps, for CSS `linear()`. */
  spring: [
    0, 0.061, 0.195, 0.352, 0.504, 0.636, 0.743, 0.826, 0.887, 0.931, 0.961, 0.981, 0.993, 1, 1.003, 1.005, 1.005,
    1.005, 1.004, 1.003, 1,
  ] as const,
  /** One turn of the running ring. */
  spinMs: 900,
} as const
export const MOTION_EASING_CSS = `cubic-bezier(${MOTION.easing.join(', ')})`
export const MOTION_SPRING_CSS = `linear(${MOTION.spring.join(', ')})`

/** The five states every thread, check and notification shows with one glyph. */
/**
 * The one pulse of everything that breathes: an ease-in-out cycle from full opacity down to `minOpacity` and back,
 * at the wall clock's phase (`pulse.ts`). `apps/web/src/styles.css` and `index.html` repeat these, which a test holds them to.
 */
export const PULSE = { periodMs: 2000, minOpacity: 0.45 } as const

/**
 * The slower, gentler pulse of the words that say work is under way (a tool group, a call, the working line): a copy in
 * the text color rises to `peak` over the muted label and back. Words are read while they move, so they breathe calmer
 * than the marks. `working-fade` and `working-glow` in `styles.css` repeat `peak`, which a test holds them to.
 */
export const WORKING_PULSE = { periodMs: 3200, peak: 0.7 } as const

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
