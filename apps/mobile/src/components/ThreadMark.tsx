import { isConversation } from '@ramu/shared/chat/conversations'
import { NO_PROJECT } from '@ramu/shared/types'
import { ThreadGlyph } from '../icons'
import { hostProjectId } from '../runtime/projectIcons'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useTheme } from '../theme'
import { ProjectIcon } from './ProjectIcon'
import { ProjectMark } from './ProjectMark'

/**
 * What leads a thread's row in every list: its repository's icon, or the speech bubbles for a thread outside any. It
 * says which thread it is, never how it stands.
 */
export function ThreadMark({
  computerId,
  projectId,
  size = 16,
}: {
  computerId: string
  projectId: string
  size?: number
}) {
  const { c } = useTheme()
  const name = useStoreValue(({ projects }) =>
    projectId === NO_PROJECT
      ? undefined
      : projects.find(
          (project) =>
            project.computerId === computerId &&
            hostProjectId(computerId, project.id) === hostProjectId(computerId, projectId),
        )?.name,
  )
  if (name) return <ProjectIcon project={{ id: projectId, name, computerId }} size={size} />
  return <ThreadGlyph size={size} color={c.text2} strokeWidth={1.8} />
}

/** What leads a row in a list that holds both: a project's board, or a thread's repository icon. */
export function RowMark({
  chat,
  computerId,
  size = 16,
}: {
  chat: Pick<Chat, 'channel' | 'projectId'>
  computerId: string
  size?: number
}) {
  return isConversation(chat) ? (
    <ProjectMark chat={chat} appKind={undefined} size={size} />
  ) : (
    <ThreadMark computerId={computerId} projectId={chat.projectId} size={size} />
  )
}
