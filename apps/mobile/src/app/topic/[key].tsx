import { useLocalSearchParams } from 'expo-router'
import { useStore } from '../../runtime/store'
import { RamuChat } from '../../components/RamuChat'
import { EVERYTHING } from '../../runtime/ramuTopics'
import { ramuChatHost } from '../../runtime/ramuHosts'
import RamuScreen from '../(tabs)/(ramu)/index'

/**
 * One of Ramu's chats, the main chat or a topic, on the host it belongs to. Every way in (the Chat list, a notification,
 * a link, search) opens it here on the root stack, full screen above the tabs as a thread opens, so the tabs below hold
 * still while it is on screen and Back returns to the Chat list where it was.
 */
export default function RamuChatScreen() {
  const { key, host, details } = useLocalSearchParams<{ key?: string; host?: string; details?: string }>()
  const store = useStore()
  const computerId = ramuChatHost(host, store.computers, store.selected)
  // Without a host to read it from, the chat says so and offers to pair, as Ramu's list does.
  if (!computerId) return <RamuScreen />
  return (
    <RamuChat
      key={`${computerId}:${key ?? EVERYTHING}`}
      computerId={computerId}
      chatKey={key ?? EVERYTHING}
      openDetails={details === '1'}
    />
  )
}
