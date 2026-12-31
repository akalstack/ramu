import { isConversation } from '@ramu/shared/chat/conversations'
import { View } from 'react-native'
import { ThreadGlyph } from '../icons'
import type { Chat } from '../runtime/types'
import { useTheme } from '../theme'
import { useChannelKinds } from './ChatsSection'
import { ProjectMark } from './ProjectMark'

const SIZE = 15
const STROKE = 1.8
/** The room an icon's 24-point drawing leaves before its first line, which starts `at` this far in. */
const room = (at: number) => ((at - STROKE / 2) / 24) * SIZE
/** Pulled out by that room, so a mark starts where the line under the title does. */
const BUBBLES = { marginLeft: -room(2) }
const BOARD = { marginLeft: -room(3) }

/** A conversation of a chat app, with that app's logo once its host has said which it is. */
function AppMark({ chat, channel }: { chat: Chat; channel: string }) {
  const kind = useChannelKinds([chat.computerId])
  const appKind = kind(chat.computerId, channel)
  return (
    <View style={appKind ? undefined : BUBBLES}>
      <ProjectMark chat={chat} appKind={appKind} size={SIZE} />
    </View>
  )
}

function ThreadKindMark({ chat }: { chat: Chat }) {
  const { c } = useTheme()
  if (!isConversation(chat))
    return (
      <View style={BUBBLES}>
        <ThreadGlyph size={SIZE} color={c.text2} strokeWidth={STROKE} />
      </View>
    )
  if (chat.channel && !chat.channel.inApp) return <AppMark chat={chat} channel={chat.channel.id} />
  return (
    <View style={BOARD}>
      <ProjectMark chat={chat} appKind={undefined} size={SIZE} />
    </View>
  )
}

/** What an open chat is, for its header: the mark the lists use before the title, and the word a screen reader says. */
export const threadKind = (chat: Chat, say: (text: string) => string) => ({
  mark: <ThreadKindMark chat={chat} />,
  label: isConversation(chat) ? say('Project') : say('Thread'),
})
