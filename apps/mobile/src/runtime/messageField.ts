/** The narrowest a letter is on average, in points at the field's size: a line is certain to hold no more than this. */
const LETTER = 5

/** How many lines `text` takes at least in a field `width` points wide. */
function linesAtLeast(text: string, width: number): number {
  const most = Math.max(1, Math.floor(width / LETTER))
  return text.split('\n').reduce((lines, line) => lines + Math.max(1, Math.ceil(line.length / most)), 0)
}

/**
 * Whether the message box's field scrolls: at its full height, and whenever its text is certain to be taller than its
 * frame, so nothing in it is out of reach even while the frame is wrong. Otherwise it must not: iOS leaves text put in
 * at once scrolled past its first line, though all of it fits.
 */
export function fieldScrolls(
  text: string,
  { width, height }: { width: number; height: number },
  { line, max }: { line: number; max: number },
): boolean {
  // Layout rounds to the screen's pixels.
  if (height > max - 1) return true
  return width > 0 && height > 0 && linesAtLeast(text, width) * line > height + 1
}
