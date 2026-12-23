import { PHONE_TYPE, RADIUS, SPACE, TYPE_SCALE } from '@ramu/shared/tokens'

// The phone's sizes, kept free of React Native so tests can hold them to the platform's minimums. They come from the
// shared tokens (packages/shared/src/tokens.ts), so the phone and the desktop keep one scale.
export const radius = {
  xs: RADIUS.kbd,
  chip: RADIUS.chip,
  /** Badges, menu rows, code and multi-line fields: the desktop's 8pt corner. */
  s: RADIUS.chip,
  /**
   * An ordinary button, one-line field or select: the desktop's 8pt control corner. Floating controls, chips, tab pills,
   * the search field and icon-only buttons are round (`full`).
   */
  control: RADIUS.control,
  /** List rows and the tiles inside them. */
  row: RADIUS.row,
  /** Small panes: tiles and code. */
  m: RADIUS.pane,
  /**
   * Cards and grouped lists. The desktop draws its cards (settings cards, panes, strips) at 12; its 20 is kept for a
   * few large surfaces, and on a 390pt-wide phone a 20pt card corner made every group read as a bubble.
   */
  l: RADIUS.pane,
  card: RADIUS.pane,
  /** The composer. */
  xl: RADIUS.composer,
  /** A toast or banner: concentric with its 32pt round buttons, set 8 in from the edge. */
  notice: RADIUS.composer,
  full: RADIUS.full,
  /**
   * The large surfaces that rise over the page: sheets and dialogs. A step over the composer's `xl`, so they read as one
   * family with it, and what Material 3 gives its own bottom sheet. See `surfaceRadius` for what sits inside them.
   */
  sheet: 28,
} as const
/**
 * The corners of what sits inside a sheet or dialog, rounder than on a page so they follow the surface's own corner:
 * cards and grouped lists, buttons, and fields. `Sheet` (ui.tsx) applies them, so new sheet content inherits them.
 */
export const surfaceRadius = { card: RADIUS.card, button: 16, field: RADIUS.pane } as const
/**
 * The one layout of a bottom sheet: how far the primary action sits below the group above it, how far from the sheet's
 * bottom edge, and how much of the screen a sheet may cover so the page behind stays readable.
 */
export const sheetLayout = { footerGap: SPACE[4], footerBottom: SPACE[4], maxHeightRatio: 0.8 } as const
export const space = { xs: SPACE[1], s: SPACE[2], m: SPACE[3], l: SPACE[4], xl: SPACE[6] } as const
/**
 * The phone's one type ladder, 11 · 12 · 13 · 15 · 17 · 20 · 28 · 34: the desktop's 11 · 12 · 13 · 14 · 16 · 20 · 28
 * with reading text a step up for arm's length. Every text takes a step from it, never a step plus or minus a point.
 */
export const typeScale = {
  micro: TYPE_SCALE.micro,
  caption: TYPE_SCALE.caption,
  control: TYPE_SCALE.control,
  /** Reading text, button and field words on the phone sit a step above the desktop's 14. */
  body: 15,
  /**
   * A card's title in the transcript and in activity lists (an agent, a pull request, a notice): the desktop's row
   * title, semibold over a `caption` line. A title is never more than one step above the line under it, so a card
   * with a `caption` second line takes this and a list row pairs `rowTitle` with `rowSecondary`.
   */
  cardTitle: TYPE_SCALE.control,
  rowTitle: PHONE_TYPE.title,
  rowSecondary: PHONE_TYPE.secondary,
  heading: 17,
  title: TYPE_SCALE.heading,
  /** A page's large title, as iOS draws them. */
  largeTitle: 34,
  hero: TYPE_SCALE.hero,
} as const

/** The smallest a touch target may be, as iOS and Android ask; a smaller control reaches it with hit slop. */
export const TOUCH_TARGET = 44

/**
 * Controls on the desktop's steps (desktop-button.tsx: sm 24, default 28, lg 32; fields 32), raised to phone heights.
 * A field is as tall as a large button, as on the desktop, so a field and its button line up in a row.
 */
export const control = {
  height: { sm: 32, default: 40, lg: TOUCH_TARGET },
  field: TOUCH_TARGET,
  /** Words on a button: body, and control on a small one (the desktop's control and caption, a step up). */
  label: { sm: TYPE_SCALE.control, default: 15, lg: 15 },
  padding: { sm: SPACE[3], default: SPACE[4], lg: SPACE[4] },
  /** The desktop's 16pt icon and 14pt compact icon. */
  icon: { sm: 14, default: 16, lg: 16 },
  gap: { sm: SPACE[1], default: 6, lg: 6 },
  /** The desktop's dimmed disabled control. */
  disabledOpacity: 0.4,
  /**
   * The controls floating in one row above the message box (Scroll to latest, Catching up, Next): one height, the send
   * button's, so the circle and the capsules beside it line up.
   */
  floating: 34,
} as const

/** The icon in an icon-only button of this size: in scale with it, and never smaller than the compact icon beside text. */
export const iconButtonGlyph = (box: number) => Math.max(control.icon.sm, Math.round(box * 0.45))

/**
 * The one spacing of the compact rows in a transcript (messages from threads, started and finished threads, events,
 * agents, goals, tool calls), so their marks stand in one column and their words in another.
 */
export const transcriptRow = {
  /** The column a row's mark is centred in, and the room between it and the words. */
  mark: 16,
  gap: SPACE[2],
  /** Where the words start. */
  indent: 16 + SPACE[2],
  /** Between the pressed fill's edge and what is in it, on every side of a row of two lines or more. */
  pad: SPACE[2],
  /** The first line's height, which its mark, time and buttons are centred on. */
  first: 20,
  /** Between a row's lines. */
  line: 2,
  /** A row of tool calls or a line nothing can be done with, whose whole width is easy to hit. */
  quiet: 32,
} as const

/** Hit slop that brings a control of this height up to the touch target. */
export const slopFor = (height: number) => Math.max(0, Math.ceil((TOUCH_TARGET - height) / 2))
