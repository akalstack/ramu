import { isConversation } from '@ramu/shared/chat/conversations'
import { NO_PROJECT } from '@ramu/shared/types'
import type { ChannelKind } from '@ramu/shared/types/channels'
import { ThreadGlyph } from '../icons'
import { hostProjectId } from '../runtime/projectIcons'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { TEXT_SCALE, useTheme } from '../theme'
import { ProjectIcon } from './ProjectIcon'
import { ProjectMark } from './ProjectMark'

/**
 * How large the icon is on a row of one or two lines. A line glyph is drawn smaller than a filled tile, which it would
 * outweigh at the same size.
 */
const ROW_ICON = { 1: { tile: 20, glyph: 18 }, 2: { tile: 24, glyph: 20 } } as const

/** Those sizes at the in-app text size, as the row's own height and words are. */
function useRowIcon(lines: 1 | 2) {
  const { textSize } = useTheme()
  const { tile, glyph } = ROW_ICON[lines]
  const scale = TEXT_SCALE[textSize]
  return { tile: Math.round(tile * scale), glyph: Math.round(glyph * scale) }
}

/**
 * What leads a thread's row in every list: its repository's icon, or the speech bubbles for a thread outside any. It
 * says which thread it is, never how it stands.
 */
export function ThreadMark({
  computerId,
  projectId,
  lines = 2,
}: {
  computerId: string
  projectId: string
  /** How many lines the row has. */
  lines?: 1 | 2
}) {
  const { c } = useTheme()
  const { tile, glyph } = useRowIcon(lines)
  const name = useStoreValue(({ projects }) =>
    projectId === NO_PROJECT
      ? undefined
      : projects.find(
          (project) =>
            project.computerId === computerId &&
            hostProjectId(computerId, project.id) === hostProjectId(computerId, projectId),
        )?.name,
  )
  if (name) return <ProjectIcon project={{ id: projectId, name, computerId }} size={tile} />
  return <ThreadGlyph size={glyph} color={c.text2} strokeWidth={1.8} />
}

/** What leads a row in a list that holds both: a project's board, or a thread's repository icon. */
export function RowMark({
  chat,
  computerId,
  appKind,
  lines = 2,
}: {
  chat: Pick<Chat, 'channel' | 'projectId'>
  computerId: string
  /** The chat app a conversation is in, once that is known. */
  appKind?: ChannelKind | undefined
  /** How many lines the row has. */
  lines?: 1 | 2
}) {
  const { glyph } = useRowIcon(lines)
  return isConversation(chat) ? (
    <ProjectMark chat={chat} appKind={appKind} size={glyph} />
  ) : (
    <ThreadMark computerId={computerId} projectId={chat.projectId} lines={lines} />
  )
}
