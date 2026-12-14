import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import type { Chat } from '../runtime/types'
import { pendingRequest } from '../runtime/threadActivity'
import { useStore } from '../runtime/store'
import { useSay } from '../i18n'
import { font, space } from '../theme'
import { Button, T } from './ui'
import { ApprovalsAboveComposer, InlineRequests, TranscriptItemView } from './Transcript'

/** How long rows just read may take to reach the screen before the read counts as failed. */
const SHOWN_WITHIN_MS = 5_000

/**
 * Reads the requests a thread's summary names when the transcript held here lacks them: a thread that is not open keeps
 * an older copy or only its last turns. Reads again on `retry`.
 */
export function useRequestLoad(chat: Chat, missing: boolean) {
  const store = useStore()
  const online = store.isOnline(chat.computerId)
  const latest = useRef(store)
  latest.current = store
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    setFailed(false)
    if (!missing || !online) return
    let stale = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const fail = () => {
      if (!stale) setFailed(true)
    }
    void latest.current.loadRequests(chat.id).then((found) => {
      if (!stale) timer = setTimeout(fail, found ? SHOWN_WITHIN_MS : 0)
    }, fail)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [missing, online, chat.id, chat.sessionId, attempt])
  return { online, failed, retry: () => setAttempt((n) => n + 1) }
}

/** What stands where a request is not here yet: it is being read, or why it was not, with Retry. */
export function RequestLoading({ load }: { load: ReturnType<typeof useRequestLoad> }) {
  const say = useSay()
  if (!load.online) return <T tone="text2">{say('Reconnect to answer this request.')}</T>
  if (!load.failed) return <T tone="text2">{say('The question is still loading.')}</T>
  return (
    <View style={{ gap: space.s, alignItems: 'flex-start' }}>
      <T tone="text2">{say('Couldn’t load the question.')}</T>
      <Button kind="secondary" title={say('Retry')} onPress={load.retry} />
    </View>
  )
}

/** The same request IDs and draft keys back the transcript, activity sheet and Needs you. */
export function InputRequests({ chat }: { chat: Chat }) {
  const say = useSay()
  const requests = chat.items.filter(pendingRequest)
  const waiting = chat.inputSummary
  // Some may be here and not all: a newer one arrived live while an older one is outside what was read.
  const missing =
    !requests.length ||
    requests.length < (waiting?.count ?? 0) ||
    !!waiting?.requests.some((request) => !chat.items.some((item) => item.id === request.requestId))
  const load = useRequestLoad(chat, missing)
  const fromHelpers = requests.some((request) => request.requestSource)
  return (
    // Answered here in place, even inside a thread screen that shows its own approvals above the message box.
    <ApprovalsAboveComposer.Provider value={false}>
      <InlineRequests.Provider value>
        <View style={{ padding: space.m, gap: space.m }}>
          {requests.map((request) => (
            <View key={request.id}>
              {fromHelpers ? (
                <T size={font.caption} tone="text2">
                  {request.requestSource?.name ?? say('Main thread')}
                </T>
              ) : null}
              {load.online ? (
                <TranscriptItemView item={request} chat={chat} />
              ) : (
                <T tone="text2">{say('Reconnect to answer this request.')}</T>
              )}
            </View>
          ))}
          {missing && (load.online || !requests.length) ? <RequestLoading load={load} /> : null}
        </View>
      </InlineRequests.Provider>
    </ApprovalsAboveComposer.Provider>
  )
}
