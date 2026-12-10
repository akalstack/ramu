import { useCallback, useEffect, useState } from 'react'
import { View } from 'react-native'
import type { PendingThreadStart } from '@ramu/shared/types'
import { CircleAlert } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { UserBubble } from './Transcript'
import { Button, T } from './ui'

/** How often a thread the host is still starting asks again, until its agent runs or the start fails. */
const PENDING_POLL_MS = 1500

/**
 * The start of a thread the host began on its own (Review with agent, Open in thread) and has not finished: its first
 * message and how far it got, read while the thread has no conversation. Once the agent runs the host's list brings the
 * session and this is null again.
 */
export function useHostStart(chat: Chat | undefined) {
  const store = useStore()
  const [data, setData] = useState<PendingThreadStart | null>(null)
  const [version, setVersion] = useState(0)
  const host = chat?.computerId
  const taskId = chat?.taskId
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
        // An older host starts threads itself before answering; nothing waits here.
        .catch(() => current && setData(null))
    read()
    return () => {
      current = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- follows the thread and each retry; `store` changes on every update
  }, [wanted, host, taskId, version])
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
  computerId,
  onRetry,
}: {
  start: PendingThreadStart
  computerId: string
  onRetry: () => Promise<void>
}) {
  const { c } = useTheme()
  const say = useSay()
  const [retrying, setRetrying] = useState(false)
  const failed = start.state === 'failed'
  return (
    <View style={{ gap: space.m, paddingTop: space.m }}>
      <UserBubble text={start.prompt} computerId={computerId} waiting />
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
