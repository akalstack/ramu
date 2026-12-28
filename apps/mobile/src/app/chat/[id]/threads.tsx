import { Redirect, useLocalSearchParams } from 'expo-router'

/** A project's threads open over its conversation; a link to their own page opens them there. */
export default function ChatThreadsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <Redirect href={{ pathname: '/chat/[id]', params: { id, threads: '1' } }} />
}
