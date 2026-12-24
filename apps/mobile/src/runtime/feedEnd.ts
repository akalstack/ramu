/**
 * Where the transcript ends above the message box. The pills floating in the row over the box (Next, Catching up)
 * take a row of their own: their height and the gap above the box are part of the end, so the last line sits above
 * them and is never covered. The round Scroll to latest button is not: it shows only away from the end.
 */
export function pillRowHeight(pillHeight: number, gap: number, pillShown: boolean): number {
  return pillShown ? pillHeight + gap : 0
}

/** The list's end inset: the message box, the pill row over it when shown, and the gap kept above everything. */
export function feedEndInset(input: { composerHeight: number; pillRow: number; endGap: number }): number {
  return Math.max(0, input.composerHeight) + Math.max(0, input.pillRow) + input.endGap
}

/**
 * Distance from the physical end of the transcript (past the last row and its trailing inset).
 * - iOS reports the active `contentInset.bottom` on scroll events (composer + pill + keyboard).
 * - Android applies a synthetic inset on its clipping wrapper that scroll events omit, so the known inset is added.
 * - Web materializes `contentInsetEndAdjustment` as a spacer inside `contentHeight`, so nothing extra is added.
 */
export function feedEndGap(input: {
  os: string
  contentHeight: number
  viewportHeight: number
  scrollOffset: number
  contentInsetBottom?: number
  endInset: number
  keyboardInset: number
}): number {
  const knownInset = Math.max(0, input.endInset) + Math.max(0, input.keyboardInset)
  const extraInset =
    input.os === 'web'
      ? 0
      : input.os === 'ios' && typeof input.contentInsetBottom === 'number' && Number.isFinite(input.contentInsetBottom)
        ? input.contentInsetBottom
        : knownInset
  return input.contentHeight + extraInset - input.scrollOffset - input.viewportHeight
}

/** How far above the end the reader is before Scroll to latest is offered. */
export const AWAY_GAP = 80

/** Scroll to latest: whether it is offered, and whether the list was sent to the end and the reader has not moved since. */
export interface LatestPill {
  away: boolean
  held: boolean
}

export const LATEST_PILL: LatestPill = { away: false, held: false }

/**
 * `scroll` is the list reporting how far the end is; `tap` is the pill; `send` is a message going out; `move` is the
 * reader dragging the list, or the screen taking it elsewhere (a match, a quote's source, an opened row).
 */
export type LatestPillEvent = { type: 'scroll'; gap: number } | { type: 'tap' | 'send' | 'move' }

/**
 * Where the list is says nothing while it is on its way to the end: its glide reports positions far from it, and rows
 * measured or written on the way push it further, which brought the pill back and away again several times for one
 * tap. So after a tap or a send it stays hidden until the reader or the screen moves the list. Returns the same object
 * when nothing changes, so a tap on a leaving pill is told apart.
 */
export function latestPill(state: LatestPill, event: LatestPillEvent): LatestPill {
  switch (event.type) {
    case 'tap':
      return state.away ? { away: false, held: true } : state
    case 'send':
      return { away: false, held: true }
    case 'move':
      return state.held ? { ...state, held: false } : state
    case 'scroll': {
      const away = !state.held && event.gap > AWAY_GAP
      return away === state.away ? state : { ...state, away }
    }
  }
}

/**
 * Whether going to the end glides there. Only a short way does: over a long one the rows in between are not measured
 * yet, so a glide heads for a guess and the list jumps once it arrives. That far it goes there at once.
 */
export function glidesToEnd(gap: number, viewportHeight: number, reducedMotion: boolean): boolean {
  return !reducedMotion && gap <= viewportHeight * 2
}
