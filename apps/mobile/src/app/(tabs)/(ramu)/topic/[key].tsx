import { useLocalSearchParams } from 'expo-router'
import { useStore } from '../../../../runtime/store'
import { RamuChat } from '../../../../components/RamuChat'
import { EVERYTHING } from '../../../../runtime/ramuTopics'
import { ramuChatHost } from '../../../../runtime/ramuHosts'

/** One of Ramu's chats, opened from Ramu's list: the main chat or a topic, on the host it was listed under. */
export default function RamuChatScreen() {
  const { key, host } = useLocalSearchParams<{ key?: string; host?: string }>()
  const store = useStore()
  const computerId = ramuChatHost(host, store.computers, store.selected)
  if (!computerId) return null
  return <RamuChat key={`${computerId}:${key ?? EVERYTHING}`} computerId={computerId} chatKey={key ?? EVERYTHING} />
}
