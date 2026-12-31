/** The room between the marks and words of a line. */
export const FITTING_GAP = 5

/**
 * Which words of a line show whole beside their marks, in `room`. The marks always show; a word that does not fit is
 * left out rather than cut. `rank` says who gets the room first, the lowest number before the others.
 */
export function fittingWords(
  parts: readonly { mark: number; word: number; rank: number }[],
  room: number,
): readonly boolean[] {
  let left = room - parts.reduce((sum, part) => sum + part.mark, 0) - FITTING_GAP * Math.max(0, parts.length - 1)
  const shows = parts.map(() => false)
  for (const at of parts.map((_, index) => index).sort((a, b) => parts[a]!.rank - parts[b]!.rank)) {
    const need = parts[at]!.word + FITTING_GAP
    // Half a point is a rounded width, not a word too long.
    if (need > left + 0.5) continue
    shows[at] = true
    left -= need
  }
  return shows
}
