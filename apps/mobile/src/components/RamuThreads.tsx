import { Fragment, useMemo, useState } from 'react'
import { Pressable } from 'react-native'
import { useRouter } from 'expo-router'
import type { RamuTopic } from '@ramu/shared/types'
import { isRamuChat } from '@ramu/shared/workThreads'
import { chatThreadGroups, chatThreadSummary } from '@ramu/shared/chat/chatThreads'
import { Layers } from '../icons'
import { font, space, useTheme } from '../theme'
import { Disclosure } from './Motion'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { threadRoute } from '../runtime/splitLayout'
import { ActivityPill } from './ActivityPill'
import { ChatRow } from './ChatRow'
import { ThreadPicker } from './paneContext'
import { SectionLabel, Sheet, SHEET_SETTLE_MS, T } from './ui'

/**
 * The threads the chat on screen looks after, as the desktop lists them beside it: a topic's own threads, or for the main
 * chat the ones no topic holds. One pill saying how many run and how many need the person sits with the chat's other
 * activity, so it adds no row, and opens them in a sheet, grouped as on the desktop: Needs you, Running, then Finished folded into one line. Picking one
 * opens that thread.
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
  const { c } = useTheme()
  const [open, setOpen] = useState(false)
  const [finishedOpen, setFinishedOpen] = useState(false)
  const groups = useMemo(() => {
    const own = store.chats.filter((chat) => chat.computerId === computerId && !isRamuChat(chat))
    const held = new Set(topics.flatMap((entry) => entry.threadIds))
    // A topic names its threads by the host's task id; the phone's own chat ids differ.
    const mine = topic
      ? own.filter((chat) => topic.threadIds.includes(chat.taskId))
      : own.filter((chat) => !held.has(chat.taskId))
    return chatThreadGroups(mine)
  }, [store.chats, computerId, topic, topics])
  const summary = chatThreadSummary(groups)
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
  if (!summary.length) return null
  const label = summary.map((part) => say(part.text, part.values)).join(' · ')
  return (
    <>
      <ActivityPill icon={Layers} label={label} onPress={() => setOpen(true)} />
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={topic ? say('Threads in this topic') : say('Threads it looks after')}
      >
        <ThreadPicker.Provider value={picker}>
          {groups.map((group) => (
            <Fragment key={group.key}>
              {group.key === 'finished' ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: finishedOpen }}
                  onPress={() => setFinishedOpen(!finishedOpen)}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: space.xs,
                    paddingHorizontal: space.l,
                    paddingTop: space.l,
                    paddingBottom: space.s,
                    backgroundColor: pressed ? c.pressed : 'transparent',
                  })}
                >
                  <T
                    size={font.caption}
                    weight="600"
                    tone="text2"
                    style={{ letterSpacing: 0.3, textTransform: 'uppercase' }}
                  >
                    {say('Finished · {0}', { 0: group.threads.length })}
                  </T>
                  <Disclosure open={finishedOpen} size={13} color={c.text2} />
                </Pressable>
              ) : (
                <SectionLabel>{say(group.label)}</SectionLabel>
              )}
              {(group.key !== 'finished' || finishedOpen) &&
                group.threads.map((chat, index) => (
                  <ChatRow
                    key={chat.id}
                    chat={chat}
                    divider={index > 0}
                    hideProjectIcon={!!topic?.projects[0] && chat.projectId === topic.projects[0].id}
                  />
                ))}
            </Fragment>
          ))}
        </ThreadPicker.Provider>
      </Sheet>
    </>
  )
}
