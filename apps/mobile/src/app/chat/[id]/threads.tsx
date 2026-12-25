import { useMemo, useState } from 'react'
import { useLocalSearchParams } from 'expo-router'
import { THREAD_BOARD_LABELS } from '@ramu/shared/chat/threadBoard'
import { useSay } from '../../../i18n'
import { MessagesSquare } from '../../../icons'
import { boardRows, chatBoard, type BoardRow } from '../../../runtime/chatBoards'
import { useLatestStore, useStoreFields } from '../../../runtime/store'
import { queuedByThread, waitingOutbox } from '../../../runtime/waitingOutbox'
import { space } from '../../../theme'
import { ChatRow } from '../../../components/ChatRow'
import { MoreLine } from '../../../components/ThreadFoldLine'
import { Nothing } from '../../../components/NeedsYouParts'
import { Header, PageLegendList, Screen } from '../../../components/Screen'
import { ThreadGroupHead } from '../../../components/ThreadGroupHead'
import { PART_KEY } from '../../../components/WorkThreads'

/**
 * The threads a chat leads, on its host and linked ones, grouped by what each needs (`threadBoard`). A thread opens as
 * its own screen, so Back returns to this list where it was left, and Back from here to the chat.
 */
export default function ChatThreadsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const say = useSay()
  const latest = useLatestStore()
  const host = id.slice(0, Math.max(0, id.indexOf(':')))
  // Whether Done is open, as the person left it on this phone; closed until they open it.
  const doneKey = `${PART_KEY}chat-done:${id}`
  const { board, title, doneOpen, outbox, computers, remaining } = useStoreFields((store) => ({
    board: chatBoard(store.chats, id),
    title: store.chats.find((chat) => chat.id === id)?.title,
    doneOpen: store.drafts[doneKey] === '1',
    outbox: store.outbox,
    computers: store.computers,
    remaining: store.doneRemaining,
  }))
  // Hosts of these threads that hold back older finished ones, read a page at a time when asked for.
  const olderHosts = useMemo(
    () => [...new Set([host, ...board.threads.map((thread) => thread.computerId)])].filter((id) => remaining[id]),
    [host, board, remaining],
  )
  const older = olderHosts.length > 0
  const rows = useMemo(() => boardRows(board, doneOpen, older), [board, doneOpen, older])
  const queued = useMemo(() => queuedByThread(waitingOutbox(outbox, computers)), [outbox, computers])
  const [loading, setLoading] = useState(false)
  const readOlder = () => {
    if (loading) return
    setLoading(true)
    void Promise.all(olderHosts.map((id) => latest().loadOlderDone(id)))
      .catch(() => {})
      .finally(() => setLoading(false))
  }
  const renderRow = (row: BoardRow) =>
    row.kind === 'head' ? (
      <ThreadGroupHead
        title={say(THREAD_BOARD_LABELS[row.group])}
        count={row.count}
        need={row.group === 'needs-you'}
        {...(row.folded === undefined
          ? null
          : { open: !row.folded, onToggle: () => latest().setDraft(doneKey, row.folded ? '1' : '0') })}
      />
    ) : row.kind === 'thread' ? (
      // The list is the chat's, so a row names its host only when it runs on another one.
      <ChatRow chat={row.chat} inBoard oneHost={row.chat.computerId === host} queued={queued.get(row.chat.id)} />
    ) : (
      <MoreLine
        words={() => ({ text: loading ? 'Loading…' : 'Show more' })}
        place="threads"
        of={say(THREAD_BOARD_LABELS.done)}
        onPress={readOlder}
      />
    )
  return (
    <Screen>
      <Header title={say('Threads')} subtitle={title} />
      <PageLegendList
        fullWidth
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => renderRow(item)}
        // What a row shows beyond its own data, so the rows on screen follow it.
        extraData={[queued, loading]}
        getItemType={(row) => row.kind}
        estimatedItemSize={60}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        ListEmptyComponent={<Nothing icon={MessagesSquare} title={say('No threads yet')} detail="" />}
      />
    </Screen>
  )
}
