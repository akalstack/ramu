import { MessageCircleDashed } from '../icons'
import { asideMark, asideSeenKey } from '@ramu/shared/chat/asideMark'
import { useSay } from '../i18n'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useThreadAsides } from '../runtime/useThreadAsides'
import type { RowChip } from './ActivityPill'

/** The thread's aside above the message box, only while it has one; it says so when an answer there is unread. */
export function useAsideChip(chat: Chat, onOpen: () => void): RowChip | null {
  const say = useSay()
  const { asides } = useThreadAsides(chat.computerId, chat.sessionId ?? undefined)
  const seen = useStoreValue((store) =>
    chat.sessionId ? store.drafts[asideSeenKey(chat.computerId, chat.sessionId)] : undefined,
  )
  const mark = chat.sessionId ? asideMark(asides, Number(seen ?? 0)) : null
  if (!mark) return null
  const unread = mark === 'unread'
  return {
    key: 'aside',
    place: 'aside',
    icon: MessageCircleDashed,
    label: unread ? say('Side questions · new') : say('Side questions'),
    accessibilityLabel: unread ? say('Side questions, new answer') : say('Side questions'),
    emphasis: unread,
    onPress: onOpen,
  }
}
