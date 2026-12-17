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
