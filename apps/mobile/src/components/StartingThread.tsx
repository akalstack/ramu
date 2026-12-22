import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { PendingThreadStart } from '@ramu/shared/types'
import { messageSender } from '@ramu/shared/chat/messageSender'
import { CircleAlert } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { IncomingRow, UserBubble } from './Transcript'
import { Button, T } from './ui'

/** How often a thread the host is still starting asks again, until its agent runs or the start fails. */
const PENDING_POLL_MS = 1500

/**
 * The start of a thread the host began on its own (Review with agent, Open in thread, or a thread an agent started) and has
 * not finished: its first message and how far it got, read while the thread has no conversation, and again once one that
 * waited in line (`parked`) leaves it. Once the agent runs the host's list brings the
 * session and this is null again.
 */
export function useHostStart(chat: Chat | undefined, parked: boolean) {
  const store = useStore()
  const [data, setData] = useState<PendingThreadStart | null>(null)
  const [version, setVersion] = useState(0)
  const host = chat?.computerId
  const taskId = chat?.taskId
  const starts = !!chat?.startSettings
  const wanted = !!chat && !chat.sessionId && !chat.pending && !!taskId
  useEffect(() => {
    if (!wanted || !host || !taskId) return setData(null)
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      void store
        .invoke(host, 'thread.pendingStart', taskId)
        .then((pending) => {
          if (!current) return
          setData(pending)
          if (pending && pending.state !== 'failed') timer = setTimeout(read, PENDING_POLL_MS)
          // Its agent runs now: the host's list carries the session.
          else if (!pending) void store.refresh(host).catch(() => {})
        })
        .catch(() => current && setData(null))
    read()
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the thread and each retry; `store` changes on every update
  }, [wanted, host, taskId, version, parked, starts])
  const retry = useCallback(async () => {
    if (!host || !taskId) return
    await store.invoke(host, 'thread.retryStart', taskId).catch(() => {
      // The reason shows again with the next read.
    })
    setVersion((n) => n + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `store` changes on every update
  }, [host, taskId])
  return { data, retry }
}

/** The thread's first message where its turn will show it, with how the start goes or why it stopped. */
export function StartingBrief({
  start,
  chat,
  onRetry,
}: {
  start: PendingThreadStart
  chat: Chat
  onRetry: () => Promise<void>
}) {
  const { c } = useTheme()
  const say = useSay()
  const [retrying, setRetrying] = useState(false)
  const failed = start.state === 'failed'
  return (
    <View style={{ gap: space.m, paddingTop: space.m }}>
      {start.from && (start.from.kind === 'ramu' || messageSender(start.from).kind !== 'person') ? (
        <IncomingRow from={start.from} chat={chat} at={start.at} />
      ) : (
        <UserBubble text={start.prompt} computerId={chat.computerId} waiting />
      )}
      {failed ? (
        <View accessibilityRole="alert" style={{ gap: space.s }}>
          <View style={{ flexDirection: 'row', gap: space.s }}>
            <CircleAlert size={16} color={c.bad} style={{ marginTop: 2 }} />
            <T size={font.control} tone="bad" style={{ flex: 1 }}>
              {start.error ?? say('The agent did not start')}
            </T>
          </View>
          <Button
            kind="secondary"
            title={retrying ? say('Retrying…') : say('Try again')}
            disabled={retrying}
            onPress={() => {
              setRetrying(true)
              void onRetry().finally(() => setRetrying(false))
            }}
          />
        </View>
      ) : (
        <T size={font.control} tone="text2" accessibilityLiveRegion="polite">
          {start.state === 'setting-up' ? say('Creating worktrees…') : say('Starting the agent…')}
        </T>
      )}
    </View>
  )
}
