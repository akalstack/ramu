import { useCallback, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import { createMessageClock, messageTime } from '@ramu/shared/chat/messageTime'
import type { Language } from '@ramu/shared/i18n'

const clock = createMessageClock()
AppState.addEventListener('change', (state) => clock.show(state === 'active'))

/** The words for when a message was sent, kept current while its row is drawn; the list draws only rows near the screen. */
export function useMessageTime(at: number, language: Language): string {
  const watch = useCallback((redraw: () => void) => clock.watch(at, redraw), [at])
  const read = () => messageTime(at, Date.now(), language)
  return useSyncExternalStore(watch, read, read)
}
