import type { Task } from '@ramu/shared/types'
import { MessagesSquare, ProjectGlyph } from '@/icons'
import { useChannelKind } from '../navigation/channelKinds'
import { useHost } from '../workspace/HostProvider'
import { BrandIcon } from './brand-icon'

type MarkProps = { size: number; 'aria-hidden'?: 'true' }

function AppMark({ channelId, ...props }: MarkProps & { channelId: string }) {
  const { id, status } = useHost()
  const kind = useChannelKind(id, channelId, status === 'connected')
  // Until its app is known, a conversation from one reads as a conversation, never as a project.
  return kind ? <BrandIcon brand={kind} size={props.size} /> : <MessagesSquare {...props} />
}

/** A project's mark on the host around it: the board, or the logo of the chat app its conversation is in. */
export function ProjectMark({ task, ...props }: MarkProps & { task: Pick<Task, 'channel'> }) {
  return task.channel && !task.channel.inApp ? (
    <AppMark channelId={task.channel.id} {...props} />
  ) : (
    <ProjectGlyph {...props} />
  )
}
