import { isConversation } from '@ramu/shared/chat/conversations'
import { ThreadGlyph } from '../icons'
import type { Chat } from '../runtime/types'
import { useTheme } from '../theme'
import { useChannelKinds } from './ChatsSection'
import { ProjectMark } from './ProjectMark'

const SIZE = 15

/** A conversation of a chat app, with that app's logo once its host has said which it is. */
function AppMark({ chat, channel }: { chat: Chat; channel: string }) {
  const kind = useChannelKinds([chat.computerId])
  return <ProjectMark chat={chat} appKind={kind(chat.computerId, channel)} size={SIZE} />
}

function ThreadKindMark({ chat }: { chat: Chat }) {
  const { c } = useTheme()
  if (!isConversation(chat)) return <ThreadGlyph size={SIZE} color={c.text2} strokeWidth={1.8} />
  if (chat.channel && !chat.channel.inApp) return <AppMark chat={chat} channel={chat.channel.id} />
  return <ProjectMark chat={chat} appKind={undefined} size={SIZE} />
}

/** What an open chat is, for its header: the mark the lists use before the title, and the word a screen reader says. */
export const threadKind = (chat: Chat, say: (text: string) => string) => ({
  mark: <ThreadKindMark chat={chat} />,
  label: isConversation(chat) ? say('Project') : say('Thread'),
})
