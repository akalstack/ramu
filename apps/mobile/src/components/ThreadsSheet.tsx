import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, Platform, useWindowDimensions, View } from 'react-native'
import { useRouter } from 'expo-router'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { LegendList, type LegendListRef } from '@legendapp/list/react-native'
import { isConversation } from '@ramu/shared/chat/conversations'
import { THREAD_BOARD_GROUPS, THREAD_BOARD_LABELS, type ThreadBoardGroup } from '@ramu/shared/chat/threadBoard'
import {
  BOARD_VIEW,
  boardChoices,
  boardDoneFilter,
  narrowing,
  showsListTools,
  viewBoard,
} from '@ramu/shared/chat/workViews'
import { useSay } from '../i18n'
import { CirclePause, Play, ThreadGlyph } from '../icons'
import { boardDone, boardRows, type BoardRow } from '../runtime/chatBoards'
import { useKeptState } from '../runtime/keptState'
import { pauseWithUndo } from '../runtime/pauseProject'
import { afterDismissals } from '../runtime/presentation'
import { threadRoute } from '../runtime/splitLayout'
import { useLatestStore, useStoreFields } from '../runtime/store'
import { threadProjectName } from '../runtime/threadProjects'
import type { Chat } from '../runtime/types'
import { useDoneList } from '../runtime/useDoneList'
import { useWorkHosts } from '../runtime/useWorkContents'
import { queuedByThread, waitingOutbox } from '../runtime/waitingOutbox'
import { font, sheetLayout, space, useTheme } from '../theme'
import { ChatRow } from './ChatRow'
import { useKeyboardHeight } from './Keyboard'
import { ListTools } from './ListTools'
import { Nothing } from './NeedsYouParts'
import { ThreadPicker } from './paneContext'
import { useLedThreads } from './StartedCounts'
import { MissingDone, MoreDoneLine } from './ThreadFoldLine'
import { ThreadGroupHead } from './ThreadGroupHead'
import { Button, Sheet, T } from './ui'
import { PART_KEY } from './WorkThreads'

const TYPING_MS = 250

type SheetRow = BoardRow | { kind: 'project'; key: string; chat: Chat }

/** Where each list was left on this phone, for the next time it opens. */
const listPlaces = new Map<string, number>()

/**
 * The threads a project or thread leads, over the conversation, and inside one of them the way to the others: there
 * `current` is marked, the project comes first, and `onSwitch` puts the picked one in the place of the open one.
 */
export function ThreadsSheet({
  id,
  current,
  open,
  onClose,
  onSwitch,
}: {
  /** The project or thread whose threads it lists. */
  id: string
  /** The thread the list is opened in, when it is one of them. */
  current?: string
  open: boolean
  onClose: () => void
  onSwitch?: (id: string) => void
}) {
  const say = useSay()
  const router = useRouter()
  const picker = {
    openId: current ?? '',
    open: (next: string) => {
      onClose()
      if (next === current) return
      if (onSwitch) onSwitch(next)
      else afterDismissals(() => router.push(threadRoute(next, 'threads')))
    },
  }
  return (
    <Sheet open={open} onClose={onClose} title={say('Threads')} scroll={false} half>
      <ThreadPicker value={picker}>
        <ThreadList id={id} current={current} />
      </ThreadPicker>
    </Sheet>
  )
}

/** The list itself, grouped by what each thread needs (`threadBoard`), in the desktop's groups and order. */
function ThreadList({ id, current }: { id: string; current?: string }) {
  const say = useSay()
  const latest = useLatestStore()
  const host = id.slice(0, Math.max(0, id.indexOf(':')))
  // Which groups are open, as the person left them on this phone; Done, which is history, starts folded.
  const foldKey = (group: ThreadBoardGroup) => `${PART_KEY}chat-${group}:${id}`
  const { chat, title, paused, viewOnly, online, choices, outbox, computers, projects } = useStoreFields((store) => ({
    chat: store.chats.find((chat) => chat.id === id),
    title: store.chats.find((chat) => chat.id === id)?.title,
    paused: store.chats.find((chat) => chat.id === id)?.paused,
    viewOnly: store.computers?.find((computer) => computer.id === host)?.access === 'viewer',
    online: store.computers?.find((computer) => computer.id === host)?.status === 'online',
    choices: THREAD_BOARD_GROUPS.map((group) => store.drafts[foldKey(group)] ?? '').join(),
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
  // Inside a thread marked done, the list opens on it: folded away it would not be marked.
  const currentDone = !!current && boardDone(board).some((thread) => thread.id === current)
  const [doneShown, setDoneShown] = useState(currentDone)
  // Then every group shows those it has, whatever is folded.
  const showsAll = !!view.query.trim() || !!view.state
  const isOpen = useCallback(
    (group: ThreadBoardGroup) => {
      const choice = choices.split(',')[THREAD_BOARD_GROUPS.indexOf(group)]
      return showsAll || (group === 'done' ? doneShown || choice === '1' : choice !== '0')
    },
    [choices, showsAll, doneShown],
  )
  const showsDone = seeksDone || isOpen('done')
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
  const project = current && !narrowed ? chat : undefined
  const rows = useMemo(
    (): SheetRow[] => [
      ...(project ? [{ kind: 'project' as const, key: 'project', chat: project }] : []),
      ...boardRows(shown, isOpen, done.part, done.missing),
    ],
    [project, shown, isOpen, done.part, done.missing],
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
  const renderRow = (row: SheetRow) =>
    row.kind === 'project' ? (
      <ChatRow chat={row.chat} inChats queued={queued.get(row.chat.id)} />
    ) : row.kind === 'head' ? (
      <ThreadGroupHead
        title={say(THREAD_BOARD_LABELS[row.group])}
        count={row.count}
        need={row.group === 'needs-you'}
        current={
          row.folded &&
          !!current &&
          !!board.sections.find(({ group }) => group === row.group)?.threads.some((thread) => thread.id === current)
        }
        {...(showsAll
          ? null
          : {
              open: !row.folded,
              onToggle: () => {
                if (row.group === 'done') setDoneShown(false)
                latest().setDraft(foldKey(row.group), row.folded ? '1' : '0')
              },
            })}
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
  const { c } = useTheme()
  const window = useWindowDimensions()
  const keyboard = useKeyboardHeight()
  // Opens at the thread it was opened in, else where it was left.
  const [start] = useState(() => {
    const at = current ? rows.findIndex((row) => row.kind === 'thread' && row.chat.id === current) : -1
    return at > 0
      ? { initialScrollIndex: { index: at, viewPosition: 0.5 } }
      : current
        ? null
        : { initialScrollOffset: listPlaces.get(id) ?? 0 }
  })
  // A thread done long ago is some steps down: the list reads on until it is there, and goes to it.
  const list = useRef<LegendListRef>(null)
  const [seeks, setSeeks] = useState(currentDone && !start?.initialScrollIndex)
  const foundAt = seeks ? rows.findIndex((row) => row.kind === 'thread' && row.chat.id === current) : -1
  const { more } = done
  const nextReady = seeks && foundAt < 0 && done.part.line?.state === 'ready'
  useEffect(() => {
    if (nextReady) more()
  }, [nextReady, more, rows.length])
  useEffect(() => {
    if (foundAt < 0) return
    setSeeks(false)
    void list.current?.scrollToIndex({ index: foundAt, viewPosition: 0.5, animated: false })
  }, [foundAt])
  const pauseLine = pausable ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.m,
        paddingHorizontal: space.l,
        paddingTop: space.s,
      }}
    >
      <T size={font.caption} tone="text2" numberOfLines={2} style={{ flex: 1 }}>
        {[paused ? say('Paused') : '', current ? '' : title].filter(Boolean).join(' · ')}
      </T>
      <Button
        kind="secondary"
        size="sm"
        icon={paused ? Play : CirclePause}
        title={say(paused ? 'Resume project' : 'Pause project')}
        disabled={changing || !online}
        onPress={togglePause}
      />
    </View>
  ) : null
  const tools = showsListTools(openCount + done.part.total, view) ? (
    <ListTools
      label={say('Search threads')}
      query={view.query}
      filters={boardChoices(offered, view, read, hostName, say)}
      onChange={(key, value) => setView({ ...view, [key]: value })}
      narrowed={narrowed}
      onClear={() => setView(BOARD_VIEW)}
    />
  ) : null
  return (
    // A sheet is a window of its own, where the rows' swipes need their own root.
    <GestureHandlerRootView
      style={
        Platform.OS === 'ios' ? { flex: 1 } : { height: window.height * sheetLayout.maxHeightRatio, flexShrink: 1 }
      }
    >
      <LegendList
        ref={list}
        {...start}
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => renderRow(item)}
        // What a row shows beyond its own data, so the rows on screen follow it.
        extraData={queued}
        getItemType={(row) => row.kind}
        estimatedItemSize={60}
        recycleItems={false}
        // The search field stays above the keys, and a tap on a row while typing opens it.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          if (!current) listPlaces.set(id, Math.max(0, nativeEvent.contentOffset.y))
        }}
        style={{ flex: 1, backgroundColor: c.window }}
        contentContainerStyle={{
          paddingBottom: space.xl * 2 + (Platform.OS === 'android' ? keyboard.height : 0),
        }}
        ListHeaderComponent={
          <>
            {pauseLine}
            {tools}
          </>
        }
        ListEmptyComponent={
          narrowed ? (
            <Nothing
              icon={ThreadGlyph}
              title={say('No threads match these filters')}
              detail={say('Try other words or filters.')}
            />
          ) : (
            <Nothing icon={ThreadGlyph} title={say('No threads yet')} detail="" />
          )
        }
      />
    </GestureHandlerRootView>
  )
}
