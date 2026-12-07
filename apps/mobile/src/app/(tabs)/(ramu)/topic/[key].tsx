import { useLocalSearchParams } from 'expo-router'
import { useStore } from '../../../../runtime/store'
import { RamuChat } from '../../../../components/RamuChat'
import { EVERYTHING } from '../../../../runtime/ramuTopics'
import { ramuChatHost } from '../../../../runtime/ramuHosts'
import RamuScreen from '../index'

/** One of Ramu's chats, opened from Ramu's list: the main chat or a topic, on the host it was listed under. */
export default function RamuChatScreen() {
  const { key, host } = useLocalSearchParams<{ key?: string; host?: string }>()
  const store = useStore()
  const computerId = ramuChatHost(host, store.computers, store.selected)
  // Without a host to read it from, the chat says so and offers to pair, as Ramu's list does.
  if (!computerId) return <RamuScreen />
  return <RamuChat key={`${computerId}:${key ?? EVERYTHING}`} computerId={computerId} chatKey={key ?? EVERYTHING} />
}
