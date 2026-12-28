import { isConversation } from '@ramu/shared/chat/conversations'
import { THREAD_BOARD_LABELS, threadBoard, type ThreadBoardCount } from '@ramu/shared/chat/threadBoard'
import { threadsOf } from '@ramu/shared/chat/threadSummary'
import { badgeText } from '@ramu/shared/countBadges'
import { useMemo } from 'react'
import { Pressable } from 'react-native'
import { useSay } from '../i18n'
import {
  boardDone,
  chatBoard,
  projectOf,
  threadsButton,
  type ChatBoard,
  type ThreadsButtonState,
} from '../runtime/chatBoards'
import { rowGoal } from '../runtime/rowGoal'
import type { SummaryPart } from '../runtime/startedSummary'
import { useStoreValue } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useDoneList } from '../runtime/useDoneList'
import { useWorkHosts } from '../runtime/useWorkContents'
import { font, radius, ROW_FONT_LIMIT, space, useTheme } from '../theme'
import { BAR_TEXT_CAP } from './Screen'
import { T } from './ui'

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

type ThreadsButtonProps = { chat: Chat; onPress: (only: Chat | null) => void }

/**
 * The way from an open chat to its threads, in the line under its title: how many are not done, or, while some need the
 * person, the amber count of those alone. When that is one thread, it goes straight there and says so. Absent for a chat
 * without threads.
 */
export function ThreadsButton({ chat, onPress }: ThreadsButtonProps) {
  const board = useStoreValue((store) => chatBoard(store.chats, chat.id))
  const doneHeld = useStoreValue(({ doneBases }) =>
    [chat, ...board.threads].every(({ computerId }) => {
      const base = doneBases[computerId]
      return !base || base.floor === 'end'
    }),
  )
  const button = threadsButton(board)
  if (!button) return null
  // Its hosts may have more done threads than this phone holds; they are asked only when that decides where it goes.
  if (button.only?.group === 'done' && !doneHeld)
    return <CountedDoneButton chat={chat} onPress={onPress} board={board} />
  return <ThreadsPill board={board} button={button} onPress={onPress} />
}

/**
 * The same button inside a thread of a project: the project's threads, to go to another one. Absent for a thread
 * outside a project and for a project's only thread, which has nowhere else to go but Back.
 */
export function SwitchThreadsButton({ id, onPress }: { id: string; onPress: () => void }) {
  const project = useStoreValue((store) => projectOf(store.chats, id))
  const board = useStoreValue((store) => chatBoard(store.chats, project ?? ''))
  const button = board.threads.length > 1 ? threadsButton(board) : null
  return button ? <ThreadsPill board={board} button={{ ...button, only: null }} onPress={onPress} /> : null
}

/** The button while the only thread this phone holds is done: the chat's hosts say whether there are more. */
function CountedDoneButton({ chat, onPress, board }: ThreadsButtonProps & { board: ChatBoard }) {
  const places = useWorkHosts(chat, board.threads)
  const { part } = useDoneList({
    key: chat.id,
    hosts: useMemo(() => places.map(({ id }) => id), [places]),
    threads: boardDone(board),
    choice: false,
    filterOf: (on) => ({ list: 'chat', ...places.find(({ id }) => id === on)?.scope }),
  })
  // Until each has answered there may be others, so it opens the list.
  return <ThreadsPill board={board} button={threadsButton(board, part.total === 1 && !part.line)!} onPress={onPress} />
}

/** It keeps its own width and never takes the title's. */
function ThreadsPill({
  board,
  button: { open, needsYou, only },
  onPress,
}: {
  board: ChatBoard
  button: ThreadsButtonState
  onPress: ThreadsButtonProps['onPress']
}) {
  const say = useSay()
  const { c } = useTheme()
  const status = board.status.map((part) => say(part.text, part.values))
  const count = needsYou || open
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={(only
        ? [say('Thread'), only.thread.title, say(THREAD_BOARD_LABELS[only.group])]
        : [say('Threads'), ...(status.length ? status : [say('{0} open', { 0: open })])]
      ).join(', ')}
      onPress={() => onPress(only?.thread ?? null)}
      // The line is short, so the finger's room reaches past it.
      hitSlop={{ top: 8, bottom: 14, left: 10, right: 10 }}
      style={({ pressed }) => ({
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        minHeight: 20,
        paddingHorizontal: space.s,
        borderRadius: radius.full,
        backgroundColor: pressed ? c.pressed : c.fill,
      })}
    >
      <T size={font.caption} weight="500" numberOfLines={1} maxFontSizeMultiplier={BAR_TEXT_CAP}>
        {say(only ? 'Thread' : 'Threads')}
      </T>
      {count ? (
        // Plain in both states: a filled badge fills the short pill and outweighs its word.
        <T
          size={font.caption}
          tone={needsYou ? 'need' : 'text2'}
          weight={needsYou ? '600' : undefined}
          maxFontSizeMultiplier={BAR_TEXT_CAP}
          style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}
        >
          {badgeText(count)}
        </T>
      ) : null}
    </Pressable>
  )
}
