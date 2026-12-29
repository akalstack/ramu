/** The fewest characters a line of text holds: a narrow column at a large text size. */
const LINE_CHARS = 24
/** Hiding this many lines or fewer saves less than the control that opens them costs. */
const SLACK_LINES = 1.5

/** Whether `text` may take more than `lines` lines, by its own breaks and length: true wherever that is not certain. */
const mayExceed = (text: string, lines: number): boolean => {
  let taken = 0
  for (const line of text.split('\n'))
    if ((taken += Math.max(1, Math.ceil(line.length / LINE_CHARS))) > lines) return true
  return false
}

/**
 * How text held to `max` lines stands: cut or whole, with Show more or Show less under it. `lines` is the whole text's
 * measured line count, null until measured. Text is never cut without a way to open it, so until then one that may be
 * too long already has the control, and one that is short enough is not cut.
 */
export function clampText(
  text: string,
  lines: number | null,
  max: number,
  open: boolean,
): { cut: boolean; toggle: 'more' | 'less' | null } {
  const long = lines === null ? mayExceed(text, max) : lines > max
  return { cut: long && !open, toggle: long ? (open ? 'less' : 'more') : null }
}

/**
 * Whether formatted text, which can only be measured as a whole, is folded to `max` lines of `lineHeight`. Until it is
 * measured (`height` null), one that may be too long is; a line or so over the limit shows whole.
 */
export const foldsText = (text: string, height: number | null, max: number, lineHeight: number): boolean =>
  height === null ? mayExceed(text, max + SLACK_LINES) : height > (max + SLACK_LINES) * lineHeight
