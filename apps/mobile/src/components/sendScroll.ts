import type { RefObject } from 'react'
import { useKeyboardScrollToEnd } from '@legendapp/list/keyboard'
import type { LegendListRef } from '@legendapp/list/react-native'

/**
 * Sending brings the transcript's end into view and closes the keyboard as one step the list runs itself. It holds the
 * list's keyboard lift while the keys go down, so the list does not move once for the closing keyboard and again for the
 * new row and the smaller message box, which bounced the conversation up and down for up to a second after Send. The
 * list gets `freeze`.
 */
export function useSendScroll(list: RefObject<LegendListRef | null>, keyboardOpen: boolean) {
  const { freeze, scrollMessageToEnd } = useKeyboardScrollToEnd({ listRef: list })
  // At once: a glide would head for the end as it was before the message was added.
  const toEnd = () => void scrollMessageToEnd({ animated: false, closeKeyboard: keyboardOpen })
  return { freeze, toEnd }
}
