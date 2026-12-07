/**
 * What sits under clamped text: Show more while it hides lines, Show less once opened, nothing when it fits. `lines`
 * is the whole text's measured line count, null until measured, so nothing shows before the text is laid out.
 */
export const clampToggle = (lines: number | null, max: number, open: boolean): 'more' | 'less' | null =>
  lines === null || lines <= max ? null : open ? 'less' : 'more'
