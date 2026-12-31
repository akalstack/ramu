import type { LegendListRef } from '@legendapp/list/react-native'
import type { RowControl } from './useRowResize'

/**
 * Keeps the page still under the finger as the row `key` of the conversation opens or closes. The list by itself keeps
 * the last row on the screen in place, so a message opened with Show more slid up by all it grew. A row keeps
 * its top, and grows or shrinks below it; one closed by a control at its foot keeps what comes after it instead, and
 * with it that control. `keys` are the rows in order. Call it before the row's new height is measured, and what it returns after.
 */
export function holdRow(
  list: Pick<LegendListRef, 'anchorVisibleContent' | 'getState' | 'scrollToOffset'> | null,
  keys: readonly string[],
  key: string,
  opens: boolean,
  control: RowControl,
): (() => void) | undefined {
  const index = keys.indexOf(key)
  if (!list || index < 0) return
  const { scroll, scrollLength, isAtEnd, positionAtIndex, sizeAtIndex } = list.getState()
  const top = positionAtIndex(index)
  // A row out of sight changes by itself, and what the reader sees must not follow it.
  if (top === undefined || top >= scroll + scrollLength || top + (sizeAtIndex(index) ?? 0) <= scroll) return
  const anchor = opens || control !== 'foot' ? key : keys[index + 1]
  if (anchor !== undefined) list.anchorVisibleContent({ key: anchor })
  // At the end the list follows the end instead, which takes the start of what was opened off the screen.
  if (opens && control !== 'reveals' && isAtEnd)
    return () => void list.scrollToOffset({ offset: scroll, animated: false })
}
