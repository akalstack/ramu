import { useMemo, useState } from 'react'
import { useRouter } from 'expo-router'
import type { RamuTopic } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'
import { attentionRank } from '@ramu/shared/chat/threadStatus'
import { Layers } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { threadRoute } from '../runtime/splitLayout'
import { ActivityPill } from './ActivityPill'
import { ChatRow } from './ChatRow'
import { ThreadPicker } from './paneContext'
import { Sheet, SHEET_SETTLE_MS } from './ui'

/**
 * The threads the chat on screen looks after, as the desktop lists them beside it: a topic's own threads, or for the main
 * chat the ones no topic holds. One pill with their count sits with the chat's other activity, so it adds no row, and
 * opens them in a sheet; picking one opens that thread.
 */
export function RamuThreads({
  computerId,
  topic,
  topics,
}: {
  computerId: string
  topic: RamuTopic | null
  /** Every open topic, so the main chat leaves out the threads a topic holds. */
  topics: readonly RamuTopic[]
}) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const [open, setOpen] = useState(false)
  const threads = useMemo(() => {
    const own = store.chats.filter(
      (chat) => chat.computerId === computerId && !isRamuChat(chat) && !chat.doneAt && chat.status !== 'archived',
    )
    const held = new Set(topics.flatMap((entry) => entry.threadIds))
    // A topic names its threads by the host's task id; the phone's own chat ids differ.
    const mine = topic
      ? own.filter((chat) => topic.threadIds.includes(chat.taskId))
      : own.filter((chat) => !held.has(chat.taskId))
    // As on the desktop: what needs the person first, then work under way, then threads that only finished.
    return mine.sort((a, b) => attentionRank(a) - attentionRank(b) || b.lastActiveAt - a.lastActiveAt)
  }, [store.chats, computerId, topic, topics])
  // The sheet closes before the thread opens, so the thread is not drawn under a sheet on its way out.
  const picker = useMemo(
    () => ({
      openId: '',
      open: (id: string) => {
        setOpen(false)
        setTimeout(() => router.push(threadRoute(id, 'threads')), SHEET_SETTLE_MS)
      },
    }),
    [router],
  )
  if (!threads.length) return null
  const label = threads.length === 1 ? say('1 thread') : say('{0} threads', { 0: threads.length })
  return (
    <>
      <ActivityPill icon={Layers} label={label} onPress={() => setOpen(true)} />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={topic ? say('Threads in this topic') : say('Threads it looks after')}
      >
        <ThreadPicker.Provider value={picker}>
          {threads.map((chat, index) => (
            <ChatRow key={chat.id} chat={chat} divider={index > 0} />
          ))}
        </ThreadPicker.Provider>
      </Sheet>
    </>
  )
}
