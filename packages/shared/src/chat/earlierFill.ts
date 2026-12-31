/** How often a conversation reads further back by itself, however little each page adds to what is on screen. */
export const EARLIER_FILLS = 5

/**
 * Whether the turns before those drawn are brought in without being asked for: the ones there leave part of the view
 * empty, so there is nothing to scroll and no way for the reader to reach the start. `asked` is how often that was done.
 */
export const leavesViewEmpty = (contentHeight: number, viewHeight: number, asked: number) =>
  viewHeight > 0 && contentHeight > 0 && contentHeight <= viewHeight && asked < EARLIER_FILLS
