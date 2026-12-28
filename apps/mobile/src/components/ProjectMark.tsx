import type { ChannelKind } from '@ramu/shared/types/channels'
import { MessagesSquare, ProjectGlyph } from '../icons'
import type { Chat } from '../runtime/types'
import { useTheme } from '../theme'
import { BrandIcon } from './Logos'

/** The icon a project has in a menu or picker: the board, or the speech bubbles for a chat app's conversation. */
export const projectIcon = (chat: Pick<Chat, 'channel'>) =>
  chat.channel && !chat.channel.inApp ? MessagesSquare : ProjectGlyph

/** A project's mark in a list: the board, or the logo of the chat app its conversation is in once that is known. */
export function ProjectMark({
  chat,
  appKind,
  size,
}: {
  chat: Pick<Chat, 'channel'>
  appKind: ChannelKind | undefined
  size: number
}) {
  const { c } = useTheme()
  if (projectIcon(chat) === ProjectGlyph) return <ProjectGlyph size={size} color={c.text2} strokeWidth={1.8} />
  if (appKind) return <BrandIcon brand={appKind} size={size} />
  return <MessagesSquare size={size} color={c.text2} strokeWidth={1.8} />
}
