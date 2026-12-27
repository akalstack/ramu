import { useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { THREAD_BOARD_LABELS } from '@ramu/shared/chat/threadBoard'
import { startedAway } from '@ramu/shared/donePages'
import { useSay } from '../../../i18n'
import { CirclePause, MessagesSquare, Play } from '../../../icons'
import { boardDone, boardRows, chatBoard, type BoardRow } from '../../../runtime/chatBoards'
import { useLatestStore, useStoreFields } from '../../../runtime/store'
import { pauseWithUndo } from '../../../runtime/pauseProject'
import { useDoneList } from '../../../runtime/useDoneList'
import { queuedByThread, waitingOutbox } from '../../../runtime/waitingOutbox'
import { space } from '../../../theme'
import { ChatRow } from '../../../components/ChatRow'
import { MissingDone, MoreDoneLine } from '../../../components/ThreadFoldLine'
import { Nothing } from '../../../components/NeedsYouParts'
import { Header, HeaderButton, PageLegendList, Screen } from '../../../components/Screen'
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
  const { board, chat, title, paused, viewOnly, online, doneOpen, outbox, computers } = useStoreFields((store) => ({
    board: chatBoard(store.chats, id),
    chat: store.chats.find((chat) => chat.id === id),
    title: store.chats.find((chat) => chat.id === id)?.title,
    paused: store.chats.find((chat) => chat.id === id)?.paused,
    viewOnly: store.computers?.find((computer) => computer.id === host)?.access === 'viewer',
    online: store.computers?.find((computer) => computer.id === host)?.status === 'online',
    doneOpen: store.drafts[doneKey] === '1',
    outbox: store.outbox,
    computers: store.computers,
  }))
  // The threads it started on other hosts, which only those hosts know the older ones of.
  const roots = useMemo(
    () => (chat ? startedAway([{ tasks: [chat], work: { [chat.id]: [...board.threads] } }]) : []),
    [chat, board],
  )
  const hosts = useMemo(() => {
    const seen = new Set(board.threads.map((thread) => thread.computerId))
    const others = computers.filter(({ id, status }) => id !== host && (seen.has(id) || status === 'online'))
    return [host, ...(roots.length ? others.map(({ id }) => id) : [])]
  }, [host, board, computers, roots])
  const done = useDoneList({
    key: id,
    hosts,
    threads: boardDone(board),
    choice: doneOpen,
    filterOf: (on) => ({ list: 'chat', ...(on === host ? { chat: id.slice(host.length + 1) } : { roots }) }),
  })
  const rows = useMemo(
    () => boardRows(board, doneOpen, done.part, done.missing),
    [board, doneOpen, done.part, done.missing],
  )
  const queued = useMemo(() => queuedByThread(waitingOutbox(outbox, computers)), [outbox, computers])
  // Nothing is left to pause once every thread is finished or done; a host that cannot pause says nothing about it.
  const pausable =
    !viewOnly &&
    paused !== undefined &&
    (paused || board.sections.some(({ group }) => group !== 'done' && group !== 'finished'))
  const [changing, setChanging] = useState(false)
  const togglePause = () => {
    setChanging(true)
    const taskId = id.slice(host.length + 1)
    void (paused ? latest().invoke(host, 'chats.resume', taskId) : pauseWithUndo(latest(), host, taskId, 'threads'))
      .catch((error: unknown) =>
        Alert.alert(
          say(paused ? 'Resume project' : 'Pause project'),
          error instanceof Error ? error.message : String(error),
        ),
      )
      .finally(() => setChanging(false))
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
    ) : row.kind === 'older' ? (
      <MoreDoneLine line={row.line} of={say(THREAD_BOARD_LABELS.done)} onPress={done.more} />
    ) : (
      <MissingDone hosts={row.hosts} />
    )
  return (
    <Screen>
      <Header
        title={say('Threads')}
        subtitle={paused ? [say('Paused'), title].filter(Boolean).join(' · ') : title}
        right={
          pausable ? (
            <HeaderButton
              icon={paused ? Play : CirclePause}
              systemIcon={paused ? 'play.circle' : 'pause.circle'}
              actionId="pause-project"
              label={say(paused ? 'Resume project' : 'Pause project')}
              disabled={changing || !online}
              onPress={togglePause}
            />
          ) : undefined
        }
      />
      <PageLegendList
        fullWidth
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => renderRow(item)}
        // What a row shows beyond its own data, so the rows on screen follow it.
        extraData={queued}
        getItemType={(row) => row.kind}
        estimatedItemSize={60}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        ListEmptyComponent={<Nothing icon={MessagesSquare} title={say('No threads yet')} detail="" />}
      />
    </Screen>
  )
}
