import { isConversation } from '@ramu/shared/chat/conversations'
import type { Task } from '@ramu/shared/types'
import { MessagesSquare, ProjectGlyph, ThreadGlyph } from '@/icons'
import { useChannelKind } from '../navigation/channelKinds'
import { useHost } from '../workspace/HostProvider'
import { BrandIcon } from './brand-icon'
import { ProjectIcon } from './project-icon'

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

/**
 * What leads a row in a list of projects and threads, on the host around it: a project's mark, a thread's repository
 * icon, or the speech bubbles for a thread outside any repository. It says what the row is, never how it stands.
 */
export function RowMark({
  task,
  repository,
  size = 14,
}: {
  task: Pick<Task, 'channel' | 'projectId'>
  repository?: { id: string; name: string } | undefined
  size?: number
}) {
  if (isConversation(task)) return <ProjectMark task={task} size={size} aria-hidden="true" />
  return repository ? <ProjectIcon project={repository} size={size} /> : <ThreadGlyph size={size} aria-hidden="true" />
}
