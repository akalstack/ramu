import { MessageCircleDashed } from '../icons'
import { asideMark, asideSeenKey } from '@ramu/shared/chat/asideMark'
import { useSay } from '../i18n'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useThreadAsides } from '../runtime/useThreadAsides'
import { ActivityPill } from './ActivityPill'

/** The thread's aside above the message box, only while it has one; it says so when an answer there is unread. */
export function AsideNotice({ chat, onOpen }: { chat: Chat; onOpen(): void }) {
  const say = useSay()
  const { asides } = useThreadAsides(chat.computerId, chat.sessionId ?? undefined)
  const seen = useStoreValue((store) =>
    chat.sessionId ? store.drafts[asideSeenKey(chat.computerId, chat.sessionId)] : undefined,
  )
  if (!chat.sessionId) return null
  const mark = asideMark(asides, Number(seen ?? 0))
  if (!mark) return null
  const unread = mark === 'unread'
  return (
    <ActivityPill
      icon={MessageCircleDashed}
      label={unread ? say('Aside · new') : say('Aside')}
      accessibilityLabel={unread ? say('Aside, new answer') : say('Aside, has questions')}
      emphasis={unread}
      onPress={onOpen}
    />
  )
}
