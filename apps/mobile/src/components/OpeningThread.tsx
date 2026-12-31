import { Folder, GitBranch } from '../icons'
import { View } from 'react-native'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useSay } from '../i18n'
import { STANDALONE, type Chat } from '../runtime/types'
import { useTheme } from '../theme'
import { Header, HeaderButton, HeaderMenu, Screen } from './Screen'
import { threadKind } from './ThreadKindMark'
import { ThreadSubtitle } from './ThreadSubtitle'

const later = () => {}

/**
 * A thread's screen in its first moment: the page and its header, as the thread itself draws them, so the slide starts
 * at the tap however long the conversation is. The thread takes its place while it slides (see `useOpening`).
 */
export function OpeningThread({ chat }: { chat: Chat }) {
  const tr = useSay()
  const { c } = useTheme()
  const project = isConversation(chat)
  // As the thread's own header: a project nobody has written in yet has nothing to browse.
  const actions = !chat.pending && !(project && !chat.items.length)
  return (
    <Screen>
      <Header
        align="left"
        back
        solid
        title={chat.title}
        kind={threadKind(chat, tr)}
        subtitle={<ThreadSubtitle chat={chat} onThreads={later} />}
        right={
          actions ? (
            <>
              {chat.projectId === STANDALONE ? (
                <HeaderButton icon={Folder} label={tr('Explorer')} systemIcon="folder" onPress={later} />
              ) : (
                <HeaderButton
                  icon={GitBranch}
                  label={tr('Source Control')}
                  systemIcon="arrow.triangle.branch"
                  onPress={later}
                />
              )}
              <HeaderMenu label={tr(project ? 'Project actions' : 'Thread actions')} onPress={later} actions={[]} />
            </>
          ) : null
        }
      />
      <View style={{ flex: 1, backgroundColor: c.window }} />
    </Screen>
  )
}
