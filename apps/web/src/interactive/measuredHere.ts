/**
 * Whether a document measured its height at the width its frame has now. Moved between its own place and the whole
 * window, it may still send the height it had at the other width, which would make its card too short or too tall until
 * it measures again. One saved by an earlier version says no width.
 */
export const measuredHere = (message: { width?: unknown }, frameWidth: number | undefined): boolean =>
  typeof message.width !== 'number' || !frameWidth || Math.abs(message.width - frameWidth) <= 1
