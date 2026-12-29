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

/** A repository's tile in a row, and a line glyph, which would outweigh the tile at its size. */
const ROW_MARK = { tile: 16, glyph: 14 }

/**
 * What leads a row in a list of projects and threads, on the host around it: a project's mark, a thread's repository
 * icon, or the speech bubbles for a thread outside any repository. It says what the row is, never how it stands. Its
 * box is as wide whichever it is, so every title in a list starts at one edge.
 */
export function RowMark({
  task,
  repository,
}: {
  task: Pick<Task, 'channel' | 'projectId'>
  repository?: { id: string; name: string } | undefined
}) {
  return (
    <span data-row-mark="" className="inline-flex size-4 flex-none items-center justify-center">
      {isConversation(task) ? (
        <ProjectMark task={task} size={ROW_MARK.glyph} aria-hidden="true" />
      ) : repository ? (
        <ProjectIcon project={repository} size={ROW_MARK.tile} />
      ) : (
        <ThreadGlyph size={ROW_MARK.glyph} aria-hidden="true" />
      )}
    </span>
  )
}
