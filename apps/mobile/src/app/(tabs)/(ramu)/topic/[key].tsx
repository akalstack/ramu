import { useLocalSearchParams } from 'expo-router'
import { useStore } from '../../../../runtime/store'
import { RamuChat } from '../../../../components/RamuChat'
import { EVERYTHING } from '../../../../runtime/ramuTopics'

/** One of Ramu's chats, opened from Ramu's list: the main chat or a topic, on the chosen host. */
export default function RamuChatScreen() {
  const { key } = useLocalSearchParams<{ key?: string }>()
  const store = useStore()
  const host = store.computers.find((pc) => pc.id === store.selected)
  if (!host) return null
  return <RamuChat key={`${host.id}:${key ?? EVERYTHING}`} computerId={host.id} chatKey={key ?? EVERYTHING} />
}
