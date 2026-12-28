import { useCallback, useEffect, useMemo, useState } from 'react'
import { Alert } from 'react-native'
import { useLocalSearchParams } from 'expo-router'
import { isConversation } from '@ramu/shared/chat/conversations'
import { THREAD_BOARD_LABELS } from '@ramu/shared/chat/threadBoard'
import {
  BOARD_VIEW,
  boardChoices,
  boardDoneFilter,
  narrowing,
  showsListTools,
  viewBoard,
} from '@ramu/shared/chat/workViews'
import { useSay } from '../../../i18n'
import { CirclePause, MessagesSquare, Play } from '../../../icons'
import { boardDone, boardRows, type BoardRow } from '../../../runtime/chatBoards'
import { useKeptState } from '../../../runtime/keptState'
import { useLatestStore, useStoreFields } from '../../../runtime/store'
import { threadProjectName } from '../../../runtime/threadProjects'
import type { Chat } from '../../../runtime/types'
import { pauseWithUndo } from '../../../runtime/pauseProject'
import { useDoneList } from '../../../runtime/useDoneList'
import { useWorkHosts } from '../../../runtime/useWorkContents'
import { queuedByThread, waitingOutbox } from '../../../runtime/waitingOutbox'
import { space } from '../../../theme'
import { ListTools } from '../../../components/ListTools'
import { ChatRow } from '../../../components/ChatRow'
import { MissingDone, MoreDoneLine } from '../../../components/ThreadFoldLine'
import { Nothing } from '../../../components/NeedsYouParts'
import { Header, HeaderButton, PageLegendList, Screen } from '../../../components/Screen'
import { useLedThreads } from '../../../components/StartedCounts'
import { ThreadGroupHead } from '../../../components/ThreadGroupHead'
import { PART_KEY } from '../../../components/WorkThreads'

const TYPING_MS = 250

/**
 * The threads a chat or thread leads, on its host and linked ones, grouped by what each needs (`threadBoard`). A thread opens as
 * its own screen, so Back returns to this list where it was left, and Back from here to the chat.
 */
export default function ChatThreadsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const say = useSay()
  const latest = useLatestStore()
  const host = id.slice(0, Math.max(0, id.indexOf(':')))
  // Whether Done is open, as the person left it on this phone; closed until they open it.
  const doneKey = `${PART_KEY}chat-done:${id}`
  const { chat, title, paused, viewOnly, online, doneOpen, outbox, computers, projects } = useStoreFields((store) => ({
    chat: store.chats.find((chat) => chat.id === id),
    title: store.chats.find((chat) => chat.id === id)?.title,
    paused: store.chats.find((chat) => chat.id === id)?.paused,
    viewOnly: store.computers?.find((computer) => computer.id === host)?.access === 'viewer',
    online: store.computers?.find((computer) => computer.id === host)?.status === 'online',
    doneOpen: store.drafts[doneKey] === '1',
    outbox: store.outbox,
    computers: store.computers,
    projects: store.projects,
  }))
  const board = useLedThreads(chat)
  const places = useWorkHosts(chat, board.threads)
  const [view, setView] = useKeptState(`threads-view:${id}`, BOARD_VIEW)
  const narrowed = narrowing(view)
  const read = useCallback(
    (thread: Chat) => ({
      host: thread.computerId,
      task: thread,
      repository: threadProjectName(thread, projects),
    }),
    [projects],
  )
  // The search asks the hosts once typing rests; what this phone holds narrows with each letter.
  const [query, setQuery] = useState(view.query)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(view.query), view.query ? TYPING_MS : 0)
    return () => clearTimeout(timer)
  }, [view.query])
  const shown = useMemo(() => ({ ...board, sections: viewBoard(board.sections, view, read) }), [board, view, read])
  // A search or a state looks for threads, so the done ones it finds show without another press.
  const seeksDone = !!view.query.trim() || view.state === 'done'
  const showsDone = seeksDone || doneOpen
  const asked = { ...view, query }
  const hosts = useMemo(
    () =>
      view.state && view.state !== 'done'
        ? []
        : places.map((place) => place.id).filter((on) => !view.host || on === view.host),
    [places, view.state, view.host],
  )
  const done = useDoneList({
    key: JSON.stringify([id, asked]),
    hosts,
    threads: boardDone(shown),
    choice: showsDone,
    filterOf: (on) => ({
      list: 'chat',
      ...places.find((place) => place.id === on)?.scope,
      ...boardDoneFilter(
        asked,
        projects.filter((project) => project.computerId === on),
      ),
    }),
  })
  const rows = useMemo(
    () => boardRows(shown, showsDone, done.part, done.missing),
    [shown, showsDone, done.part, done.missing],
  )
  const queued = useMemo(() => queuedByThread(waitingOutbox(outbox, computers)), [outbox, computers])
  // Nothing is left to pause once every thread is finished or done; a host that cannot pause says nothing about it.
  const pausable =
    !viewOnly &&
    !!chat &&
    isConversation(chat) &&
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
        {...(row.folded === undefined || seeksDone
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
  const openCount = board.sections.reduce((sum, { group, threads }) => sum + (group === 'done' ? 0 : threads.length), 0)
  const offered =
    done.part.total && !boardDone(board).length
      ? [...board.sections, { group: 'done' as const, threads: [] }]
      : board.sections
  const hostName = (on: string) => computers.find((computer) => computer.id === on)?.name ?? on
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
        ListHeaderComponent={
          showsListTools(openCount + done.part.total, view) ? (
            <ListTools
              label={say('Search threads')}
              query={view.query}
              filters={boardChoices(offered, view, read, hostName, say)}
              onChange={(key, value) => setView({ ...view, [key]: value })}
              narrowed={narrowed}
              onClear={() => setView(BOARD_VIEW)}
            />
          ) : undefined
        }
        ListEmptyComponent={
          narrowed ? (
            <Nothing
              icon={MessagesSquare}
              title={say('No threads match these filters')}
              detail={say('Try other words or filters.')}
            />
          ) : (
            <Nothing icon={MessagesSquare} title={say('No threads yet')} detail="" />
          )
        }
      />
    </Screen>
  )
}
