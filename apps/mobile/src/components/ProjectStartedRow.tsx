import { useRouter } from 'expo-router'
import { MessageCircle } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat, TranscriptItem } from '../runtime/types'
import { useTheme } from '../theme'
import { RowAction, RowActions, TranscriptRow } from './TranscriptRow'

/** The agent started another project, which is on its own from then on; the line opens it. */
export function ProjectStartedRow({
  item,
  chat,
}: {
  item: Extract<TranscriptItem, { kind: 'project-started' }>
  chat: Chat
}) {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const project = store.chats.find((other) => other.computerId === chat.computerId && other.taskId === item.taskId)
  const title = project?.title ?? item.title
  const words = item.moved
    ? say('Started the project “{0}”. {1} threads report there now.', { 0: title, 1: item.moved })
    : say('Started the project “{0}”', { 0: title })
  return (
    <TranscriptRow
      label={words}
      icon={<MessageCircle size={14} color={c.text2} />}
      title={words}
      titleLines={4}
      below={
        project ? (
          <RowActions>
            <RowAction
              label={say('Open project')}
              onPress={() => router.push({ pathname: '/chat/[id]', params: { id: project.id } })}
            />
          </RowActions>
        ) : null
      }
    />
  )
}
