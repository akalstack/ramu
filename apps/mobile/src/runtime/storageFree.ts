// What the phone's Free up space removes after a fresh measurement: only the items safe to remove, grouped by what
// removing them does. No React Native in here, so it is unit tested.
import { groupByUndo, preselected, selectedBytes, type StorageItem } from '@ramu/shared/storage'

/**
 * The safe items of a measurement (never work that is not committed or pushed), the bytes they free together and the
 * groups the sheet lists them in, plus how many removable items are left for the desktop to ask about.
 */
export function safeToFree(items: readonly StorageItem[]) {
  const ids = preselected(items)
  const chosen = new Set(ids)
  const safe = items.filter((item) => chosen.has(item.id))
  return {
    ids,
    bytes: selectedBytes(items, ids),
    groups: groupByUndo(safe),
    asking: items.filter((item) => item.removable && !chosen.has(item.id)).length,
  }
}
