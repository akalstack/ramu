import { useEffect, useRef } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import type { Chat } from '../runtime/types'
import { pendingRequest } from '../runtime/threadActivity'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { Button, T } from './ui'
import { ApprovalsAboveComposer, InlineRequests, TranscriptItemView } from './Transcript'
/** The same request IDs and draft keys back the transcript, activity sheet and Needs you. */
export function InputRequests({ chat }: { chat: Chat }) {
  const store = useStore()
  const say = useSay()
  const router = useRouter()
  const online = store.isOnline(chat.computerId)
  const requests = chat.items.filter(pendingRequest)
  const waiting = !requests.length
  // A thread that is not open keeps only its last messages here, and the question may be older than those or newer than
  // the last read. Read this thread in full now, so the form comes up without opening the thread.
  const latest = useRef(store)
  latest.current = store
  useEffect(() => {
    if (!waiting || !online || !chat.taskId) return
    void latest.current.refresh(chat.computerId, new Set([chat.taskId])).catch(() => {})
  }, [waiting, online, chat.computerId, chat.taskId])
  // The Needs you knows a thread waits before its messages are here; until they are, the thread itself can answer.
  if (waiting)
    return (
      <View style={{ padding: space.m, gap: space.s, alignItems: 'flex-start' }}>
        <T tone="text2">{say('The question is still loading.')}</T>
        <Button
          kind="secondary"
          title={say('Open thread to answer')}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chat.id } })}
        />
      </View>
    )
  return (
    // Answered here in place, even inside a thread screen that shows its own approvals above the message box.
    <ApprovalsAboveComposer.Provider value={false}>
      <InlineRequests.Provider value>
        <View style={{ padding: space.m, gap: space.m }}>
          {requests.map((request) => (
            <View key={request.id}>
              <T size={font.caption} tone="text2">
                {request.requestSource?.name ?? say('Main thread')}
              </T>
              {online ? (
                <TranscriptItemView item={request} chat={chat} />
              ) : (
                <T tone="text2">{say('Reconnect to answer this request.')}</T>
              )}
            </View>
          ))}
        </View>
      </InlineRequests.Provider>
    </ApprovalsAboveComposer.Provider>
  )
}
