/** From this width the Changes toolbar shows everything. */
export const FULL_HEADER_PX = 460

/**
 * What the Changes toolbar gives up as its pane narrows, always in this order: the word Git, search (which moves into
 * the "…" menu), then the branch's name. What is compared, the "…" menu and the Git menu always stay.
 */
export function headerFolds(width: number) {
  return { gitWord: width < FULL_HEADER_PX, search: width < 350, branch: width < 300 }
}
