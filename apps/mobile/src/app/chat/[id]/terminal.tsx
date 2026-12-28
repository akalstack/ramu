import { useLocalSearchParams, useRouter } from 'expo-router'
import { useChat, useStore } from '../../../runtime/store'
import { composerDraftKey } from '../../../runtime/composerDrafts'
import { terminalDraftKey, withScreen } from '../../../runtime/terminalChat'
import { TerminalScreen, terminalCtx } from '../../../components/TerminalScreen'
import { ThreadNotHere } from '../../../components/ThreadNotHere'

/** The terminal for a chat's workspace; its sessions are shared with every chat in the same project or worktree. */
export default function ChatTerminal() {
  const { id, focus } = useLocalSearchParams<{ id: string; focus?: string }>()
  const chat = useChat(id)
  const store = useStore()
  const router = useRouter()
  if (!chat?.taskId) return <ThreadNotHere id={id} />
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
