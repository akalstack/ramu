import { useLocalSearchParams, useRouter } from 'expo-router'
import { useChat, useStore, useStoreFields } from '../../../runtime/store'
import { missingThread } from '../../../runtime/conversationOpen'
import { useThreadLookup } from '../../../runtime/useThreadLookup'
import { composerDraftKey } from '../../../runtime/composerDrafts'
import { terminalDraftKey, withScreen } from '../../../runtime/terminalChat'
import { TerminalScreen, terminalCtx } from '../../../components/TerminalScreen'
import { Header, Screen } from '../../../components/Screen'
import { useSay } from '../../../i18n'

/** The terminal for a chat's workspace; its sessions are shared with every chat in the same project or worktree. */
export default function ChatTerminal() {
  const say = useSay()
  const { id, focus } = useLocalSearchParams<{ id: string; focus?: string }>()
  const chat = useChat(id)
  const store = useStore()
  const router = useRouter()
  const listedOn = useStoreFields((s) => {
    const hostId = id.slice(0, Math.max(0, id.indexOf(':')))
    return { status: s.computers.find((computer) => computer.id === hostId)?.status, read: s.threadReads?.[hostId] }
  })
  const { lookup } = useThreadLookup(id, !!chat, listedOn.status, listedOn.read)
  if (!chat?.taskId) {
    const missing = missingThread(listedOn.status, listedOn.read, lookup)
    return (
      <Screen>
        <Header
          title={
            missing === 'deleted'
              ? say('This thread was deleted')
              : missing === 'missing'
                ? say('Thread not found')
                : ''
          }
          name=""
        />
      </Screen>
    )
  }
  return (
    <TerminalScreen
      computerId={chat.computerId}
      ctx={terminalCtx(chat)}
      {...(focus ? { focus } : {})}
      onBack={() => router.dismissTo({ pathname: '/chat/[id]', params: { id } })}
      onAddToChat={(attachment) => {
        const key = terminalDraftKey(composerDraftKey(chat))
        store.setDraft(key, withScreen(store.drafts, key, attachment))
        router.dismissTo({ pathname: '/chat/[id]', params: { id } })
      }}
    />
  )
}
