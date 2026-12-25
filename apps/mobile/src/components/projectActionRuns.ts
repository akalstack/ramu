import { Alert } from 'react-native'
import type { Chat, MobileProject } from '../runtime/types'

type Say = (text: string) => string

/** As on the desktop: the project's open threads, leaving pinned and done ones where they are. */
export const archivableChats = (chats: readonly Chat[], project: Pick<MobileProject, 'id' | 'computerId'>): Chat[] =>
  chats.filter(
    (chat) =>
      chat.computerId === project.computerId &&
      chat.projectId === project.id &&
      chat.status !== 'archived' &&
      chat.pinnedAt === null &&
      !chat.doneAt,
  )

/** Asks before a project and its threads are removed from the host; its folders, worktrees and branches stay. */
export function confirmRemoveProject(say: Say, name: string, remove: () => void) {
  Alert.alert(
    say('Remove repository?'),
    `${name}\n\n${say(
      'Its threads, archived ones included, are deleted with their agent transcripts, and their running agents and commands stop. Folders, worktrees and branches on the host stay.',
    )}`,
    [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Remove'), style: 'destructive', onPress: remove },
    ],
  )
}
