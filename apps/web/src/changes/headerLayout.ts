/**
 * What the Changes toolbar gives up as its pane narrows, always in this order: the word Git, search (which moves into
 * the "…" menu), then the branch's name. What is compared, the "…" menu and the Git menu always stay.
 */
export function headerFolds(width: number) {
  return { gitWord: width < 460, search: width < 350, branch: width < 300 }
}
