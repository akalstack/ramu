/** From this width the Changes toolbar shows everything. */
export const FULL_HEADER_PX = 460

/** Below this width a button beside the Git menu is only its icon; a comparison in the same row needs more. */
const ACTION_LABEL_PX = 560

/** Below this width a branch comparison leaves the row to both names, and the actions take a row of their own. */
export const COMPARE_ROW_PX = 620

/**
 * What the Changes toolbar gives up as its pane narrows, always in this order: the word Git, search (which moves into
 * the "…" menu), then the branch's name. What is compared, the "…" menu and the Git menu always stay.
 */
export function headerFolds(width: number) {
  return { gitWord: width < FULL_HEADER_PX, search: width < 350, branch: width < 300 }
}

/** Whether a button beside the Git menu has room for its words. */
export function actionLabelFits(width: number, comparing: boolean) {
  return width >= ACTION_LABEL_PX + (comparing && width >= COMPARE_ROW_PX ? 200 : 0)
}
