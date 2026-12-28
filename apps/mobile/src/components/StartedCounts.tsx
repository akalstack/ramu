import { isConversation } from '@ramu/shared/chat/conversations'
import { threadBoard, type ThreadBoardCount } from '@ramu/shared/chat/threadBoard'
import { threadsOf } from '@ramu/shared/chat/threadSummary'
import { useMemo } from 'react'
import { Pressable } from 'react-native'
import { useSay } from '../i18n'
import { chatBoard, threadsButton, type ChatBoard } from '../runtime/chatBoards'
import { rowGoal } from '../runtime/rowGoal'
import type { SummaryPart } from '../runtime/startedSummary'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { font, radius, ROW_FONT_LIMIT, space, useTheme } from '../theme'
import { BAR_TEXT_CAP } from './Screen'
import { CountBadge, T } from './ui'

/**
 * The threads a project or thread leads, in the groups of the Threads list, from the live list the phone keeps: a
 * project's on every host, a thread's on its own.
 */
export function useLedThreads(chat: Chat | undefined): Pick<ChatBoard, 'threads' | 'sections'> {
  const own = !!chat && !isConversation(chat)
  const board = useStoreValue((store) => (own ? null : chatBoard(store.chats, chat?.id ?? '')))
  const chats = useStoreValue((store) => (own ? store.chats : null))
  const computerId = chat?.computerId
  const taskId = chat?.taskId ?? ''
  return useMemo(() => {
    if (board) return board
    const threads = threadsOf(
      taskId,
      // The shared rule reads the host's own ids, which the links between threads use.
      (chats ?? [])
        .filter((other) => other.computerId === computerId)
        .map((other) => ({ ...other, id: other.taskId, chat: other })),
    ).map((led) => led.chat)
    return { threads, sections: threadBoard(threads, rowGoal) }
  }, [board, chats, computerId, taskId])
}

/**
 * What a chat says of its threads, "2 working · 1 needs you", drawn again only when those words change: a list of rows
 * never redraws for a thread that writes. Empty for a thread, and while none is at work, asks or waits for a review.
 */
export function useChatThreadsStatus(chat: Chat): readonly ThreadBoardCount[] {
  return useStoreValue((store) => chatBoard(store.chats, chat.id).status)
}

/** Counts parted by dots, with needs you in its colour. Nothing when there is nothing to count. */
export function SummaryLine({ parts, size = font.caption }: { parts: readonly SummaryPart[]; size?: number }) {
  const say = useSay()
  if (!parts.length) return null
  return (
    <T size={size} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }} maxFontSizeMultiplier={ROW_FONT_LIMIT}>
      {parts.map((part, index) => (
        <T key={part.kind} size={size} tone={part.tone} weight={part.strong ? '600' : undefined}>
          {`${index ? ' · ' : ''}${say(part.text, part.values)}`}
        </T>
      ))}
    </T>
  )
}

/**
 * The way from an open chat to its threads, in the line under its title: how many are not done, or, while some need the
 * person, the amber count of those alone. Absent for a chat without threads. It keeps its own width and never takes the
 * title's.
 */
export function ThreadsButton({ chat, onPress }: { chat: Chat; onPress: () => void }) {
  const say = useSay()
  const { c } = useTheme()
  const board = useStoreValue((store) => chatBoard(store.chats, chat.id))
  const counts = threadsButton(board)
  if (!counts) return null
  const status = board.status.map((part) => say(part.text, part.values))
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[say('Threads'), ...(status.length ? status : [say('{0} open', { 0: counts.open })])].join(
        ', ',
      )}
      onPress={onPress}
      // The line is short, so the finger's room reaches past it.
      hitSlop={{ top: 8, bottom: 14, left: 10, right: 10 }}
      style={({ pressed }) => ({
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        minHeight: 20,
        paddingLeft: space.s,
        paddingRight: counts.needsYou ? 1 : space.s,
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : c.fill,
      })}
    >
      <T size={font.caption} weight="500" numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_CAP}>
        {say('Threads')}
      </T>
      {counts.needsYou ? (
        <CountBadge count={counts.needsYou} />
      ) : counts.open ? (
        <T
          size={font.caption}
          tone="text2"
          maxFontSizeMultiplier={BAR_TEXT_CAP}
          style={{ fontVariant: ['tabular-nums'] }}
        >
          {String(counts.open)}
        </T>
      ) : null}
    </Pressable>
  )
}
