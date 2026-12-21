export type CollapsingPhase = 'shown' | 'collapsing' | 'hidden' | 'expanding'

/**
 * Where the transcript ends above the message box. The pills floating in the row over the box (Next, Catching up)
 * take a row of their own: their height and the gap above the box are part of the end, so the last line sits above
 * them and is never covered. The round Scroll to latest button is not: it shows only away from the end.
 */
export function pillRowHeight(pillHeight: number, gap: number, pillShown: boolean): number {
  return pillShown ? pillHeight + gap : 0
}

/**
 * The composer height the transcript's end reserves. While the reader scrolls up into history, the idle composer folds
 * its toolbar into a compact bar (`resting`), then unfolds as they return to the bottom. Shrinking the list's bottom
 * inset for that temporary fold cuts the scroll range short and forces the inset to grow mid-scroll on the way back
 * down (fighting momentum, oscillating `away`, or leaving the last messages behind the expanded composer). Keeping the
 * expanded height reserved throughout the fold avoids any inset churn while still tracking real height changes (chips,
 * multiline drafts, attachments, trays) in every phase.
 */
export function composerInsetHeight(input: {
  measured: number
  phase: CollapsingPhase
  collapsedBy: number
  expanded: number
}): number {
  const measured = Math.max(0, input.measured)
  const collapsedBy = Math.max(0, input.collapsedBy)
  const expanded = Math.max(0, input.expanded)
  if (input.phase === 'shown') return measured
  if (input.phase === 'hidden') return measured + collapsedBy
  return Math.max(measured, Math.min(expanded, measured + collapsedBy))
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
