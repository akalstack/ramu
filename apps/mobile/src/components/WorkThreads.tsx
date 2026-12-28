import { LoadingLine } from './LoadingLine'
import type { LegendListRef } from '@legendapp/list/react-native'
import { translate } from '@ramu/shared/i18n'
import { chosenIdentity, identityChoices } from '@ramu/shared/identities'
import { IDENTITY_VIEW_KEY, useHostsIdentities } from '../runtime/identities'
import { chatBoard } from '../runtime/chatBoards'
import { queuedByThread, waitingOutbox } from '../runtime/waitingOutbox'
import { recentThreads } from '../runtime/recentThreads'
import { chatsRows, identityOfProject, inIdentityView, splitDone, pinnedSplit } from '../runtime/threadGroups'
import {
  type DoneLine,
  foldText,
  pickedThreadList,
  THREADS_SHOWN,
  type FoldChoice,
  type ThreadsFold,
} from '@ramu/shared/chat/threadFold'
import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { staysInView, workGroup } from '@ramu/shared/workGroups'
import { isConversation, isInAppChat, type ConversationGroup } from '@ramu/shared/chat/conversations'
import type { ProjectGroup } from '@ramu/shared/types'
import { startedAway, type DoneFilter } from '@ramu/shared/donePages'
import { BackHandler, Platform, Pressable, ScrollView as HScroll, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { projectSettingsHref } from '../runtime/projectSettingsModel'
import { listOrder } from '@ramu/shared/chat/threadOrder'
import { startManualOrder, THREAD_SORT_KEY, threadSortOf } from '../runtime/threadSort'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import {
  Archive,
  ArrowUpDown,
  Check,
  Hourglass,
  NewThreadGlyph,
  Plus,
  Search,
  SlidersHorizontal,
  ThreadGlyph,
  Trash2,
  Unlink,
  WifiOff,
  X,
} from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useLatestStore, useStore } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { useDoneList } from '../runtime/useDoneList'
import { useT } from '../i18n'
import { Header, HeaderButton, HeaderMenu, LargeTitle, Screen, useScrolledUnderBar, PageLegendList } from './Screen'

import { WorkPinned } from './WorkPinned'
import { FloatingActionButton } from './FloatingActionButton'
import { ChatRow } from './ChatRow'
import { MissingDone, MoreDoneLine, MoreLine, ThreadFoldLine, type FoldPlace } from './ThreadFoldLine'
import { Button, Chip, SectionLabel, Sheet, T } from './ui'
import { FirstRunCard } from './FirstRunCard'
import { HeaderActionsSheet, menuOf, type HeaderAction } from './HeaderActions'
import { SheetGroup, SheetOption } from './SheetOptions'
import { inProject, projectChoices } from '../runtime/threadProjects'
import { rowGoal } from '../runtime/rowGoal'
import { Nothing } from './NeedsYouParts'
import { TopFade } from './Glass'
import { OfflineHostsLine } from './OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import { HostChip } from './HostChip'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import { useBulkThreadActions } from './BulkThreadActions'
import { BulkModelSheet } from './BulkModelSheet'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { threadsSync } from '../runtime/threadsSync'
import { routingRows, useRoutingStarts } from '../runtime/routingStarts'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import {
  CHATS_FOLDED_KEY,
  ChatAppHead,
  ChatsHead,
  chatAppFoldedKey,
  OwnGroupHead,
  ownGroupFoldedKey,
  StartChatRow,
  useChannelKinds,
  useInAppChat,
  useNewWork,
} from './ChatsSection'
import { PullRefresh } from './PullRefresh'
import { PickSheet } from './PickSheet'

type Position = { gap?: number }
type HomeRow = { key: string } & Position &
  (
    | { kind: 'label'; text: string; right?: string }
    | {
        kind: 'chat'
        chat: Chat
        earlierRuns?: number
        inChats?: boolean
      }
    // What a list keeps back, on one line after its open rows; the keys name its halves for `partOpen`.
    | { kind: 'fold'; fold: ThreadsFold; place: FoldPlace; moreKey: string; doneKey: string }
    // The next done threads of a long list, and the hosts whose older ones are missing for now.
    | { kind: 'done-more'; line: DoneLine }
    | { kind: 'done-missing'; hosts: string[] }
    // More of the flat filtered list.
    | { kind: 'more'; count: number }
    | { kind: 'chats-head'; host: string; folded: boolean; attention: 'needs-you' | 'running' | null }
    | {
        kind: 'chats-group'
        group: ConversationGroup<Chat>
        count: number
        folded: boolean
        attention: 'needs-you' | 'running' | null
        namesHost: boolean
      }
    | {
        kind: 'own-group'
        group: ProjectGroup
        count: number
        folded: boolean
        attention: 'needs-you' | 'running' | null
      }
    | { kind: 'chats-start'; host: string }
  )

/** Where this phone keeps which parts of its lists are open, each by its key below. */
export const PART_KEY = 'pref-device:fold:'
const OPEN_KEY = 'open'
const DONE_KEY = 'section:done'
const chatsMoreKey = (part: string) => `chats-more:${part}`

/**
 * The Threads tab: the hosts' cards, then Chats (chats in the app and chat apps' conversations), then Threads: open
 * threads newest first across projects, each row naming its project and what it needs, and the rest and
 * the done ones behind one line at its end, as on the desktop. **Hosts** at the top left
 * opens each host's resources and disk; `hostsOpen` opens it at once, for a link that asks for the hosts. Projects and
 * their menus are in New thread's project picker, as on the desktop.
 */
/** Whether the list shows only the selected host, kept with this device's other list preferences. */
export const ONE_HOST_KEY = 'pref-device:threadsOneHost'

export function WorkThreads() {
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const edge = useScrolledUnderBar<LegendListRef>(40)
  const store = useStore()
  const latest = useLatestStore()
  const { projects, selected, computers, outbox } = store
  const starting = useRoutingStarts()
  // A message whose repository is still being chosen lists from the tap on, before it is a thread.
  const chats = useMemo(() => [...routingRows(starting), ...store.chats], [starting, store.chats])
  // With several hosts the list merges all of them by default; picking one host shows just that host, remembered on
  // this device, and New starts there since picking it selects it.
  const multi = showsHost(computers.length)
  const allHosts = store.drafts?.[ONE_HOST_KEY] !== '1'
  const setAllHosts = (all: boolean) => store.setDraft(ONE_HOST_KEY, all ? '0' : '1')
  const merged = multi && allHosts
  const queued = queuedByThread(waitingOutbox(outbox, computers))
  const listed = merged ? computers : computers.filter((host) => host.id === selected)
  const away = useAwayHosts(listed)
  const offline = {
    hosts: listed,
    away,
    // Threads arrive as they change, so the list is as old as the host's last connection.
    saved: (id: string) =>
      chats.some((chat) => chat.computerId === id)
        ? { at: listed.find((host) => host.id === id)?.lastSeen || null }
        : null,
  }
  const [historyLimit, setHistoryLimit] = useState(20)
  const pc = computers.find((x) => x.id === selected)
  const selection = useThreadSelection()
  const bulk = useBulkThreadActions()
  const [bulkModelChats, setBulkModelChats] = useState<Chat[] | null>(null)
  const picked = useMemo(() => chats.filter((chat) => selection.ids.has(chat.id)), [chats, selection.ids])
  // Deleted threads leave the selection; leaving the tab ends selecting.
  useEffect(() => threadSelection.keep(new Set(chats.map((chat) => chat.id))), [chats])
  useFocusEffect(useCallback(() => () => threadSelection.clear(), []))
  useEffect(() => {
    if (!selection.on) return
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      threadSelection.clear()
      return true
    })
    return () => back.remove()
  }, [selection.on])

  // Pulling down reads the shown hosts' threads again.
  const [pulling, setPulling] = useState(false)
  const pullToRefresh = () => {
    setPulling(true)
    void Promise.all(
      computers.filter((host) => merged || host.id === selected).map((host) => store.refresh(host.id).catch(() => {})),
    ).finally(() => setPulling(false))
  }

  type StatusFilter = 'all' | 'running' | 'needs-input' | 'failed'
  const [filter, setFilter] = useState<StatusFilter>('all')
  // A project by name, as on the desktop, so the same project on several hosts is one choice.
  const [project, setProject] = useState<string | null>(null)
  const [pickingProject, setPickingProject] = useState(false)
  const [pickingStatus, setPickingStatus] = useState(false)
  // Narrowing by identity, once the shown hosts have two or more. It narrows the whole list (chats, helpers, done and
  // the status counts), not only the open threads; search still finds every thread.
  const shownHosts = useMemo(
    () => (merged ? computers.map((computer) => computer.id) : [selected]),
    [merged, computers, selected],
  )
  const newWork = useNewWork(shownHosts, selected)
  const identities = useHostsIdentities(shownHosts)
  const identityView = store.drafts?.[IDENTITY_VIEW_KEY] ?? 'all'
  const identityList = useMemo(
    () => identityChoices(shownHosts.map((id) => identities.get(id))),
    [identities, shownHosts],
  )
  const only = useMemo(
    () => chosenIdentity(identityList, identityView.startsWith('only:') ? identityView.slice(5) : null),
    [identityList, identityView],
  )
  // Archived threads are never listed here: the Archived page has them.
  const onHosts = useMemo(
    () =>
      chats.filter(
        (x) =>
          !isArchivedThread(x) &&
          (merged || x.computerId === selected) &&
          inIdentityView(identityOfProject(identities, x.computerId, x.projectId), only),
      ),
    [chats, selected, merged, identities, only],
  )
  const projectList = useMemo(() => projectChoices(onHosts, projects), [onHosts, projects])
  // A project no longer listed (its threads gone, or another host picked) stops narrowing the list.
  const shownProject = project !== null && projectList.includes(project) ? project : null
  const scoped = useMemo(
    () => onHosts.filter((x) => inProject(x, projects, shownProject)),
    [onHosts, projects, shownProject],
  )
  const settingsProject = useMemo(() => {
    const named = shownProject === null ? [] : projects.filter((entry) => entry.name === shownProject)
    return named.find((entry) => entry.computerId === selected) ?? named[0] ?? null
  }, [projects, shownProject, selected])
  const mine = useMemo(() => {
    return scoped.filter((x) => filter === 'all' || x.status === filter).sort((a, b) => b.lastActiveAt - a.lastActiveAt)
  }, [scoped, filter])
  const filtering = filter !== 'all'
  const sync = threadsSync(
    computers
      .filter((host) => merged || host.id === selected)
      .map((host) => ({ status: host.status, read: store.threadReads?.[host.id] })),
    mine.length > 0,
  )
  // A re-read that finishes at once stays silent, so returning to the app does not flash a line above the list.
  const refreshing = useDelayedStatus('threads', sync === 'refreshing' ? sync : null)

  // Conversations lead the list under Chats whatever they are doing, so the sections below never list them again.
  const inAppOn = useInAppChat()
  const sort = threadSortOf(store.drafts)
  const [menuOpen, setMenuOpen] = useState(false)
  const [sorting, setSorting] = useState(false)
  const { drafts, setDraft } = store
  const chatsFolded = drafts?.[CHATS_FOLDED_KEY] === '1'
  // The parts of the lists the person opened or closed, by key, remembered on this phone; all start closed. As one value
  // for the same reason as the folds below.
  const left = Object.entries(drafts ?? {})
    .filter(([key]) => key.startsWith(PART_KEY))
    .map(([key, value]) => `${key.slice(PART_KEY.length)}\n${value}`)
    .join('\n\n')
  const partOpen = useMemo(() => {
    const parts = new Map(left.split('\n\n').map((part) => part.split('\n') as [string, string]))
    return (key: string): FoldChoice => (parts.has(key) ? parts.get(key) === '1' : undefined)
  }, [left])
  const toggle = (key: string) => {
    // A group opens at once: this list is toggled many times a day, and the rows are virtualised.
    setDraft(PART_KEY + key, partOpen(key) ? '0' : '1')
  }
  // The folded chat app groups as one value, so typing a draft elsewhere does not build the list again.
  const foldedApps = Object.keys(drafts ?? {})
    .filter((key) => key.startsWith(chatAppFoldedKey({ key: '' })) && drafts[key] === '1')
    .join('\n')
  const foldedGroups = Object.keys(drafts ?? {})
    .filter((key) => key.startsWith(ownGroupFoldedKey({ id: '' })) && drafts[key] === '1')
    .join('\n')
  const chatsPart = useMemo(
    () =>
      chatsRows(mine, {
        hostOf: (chat) => chat.computerId,
        hosts: shownHosts,
        inAppOn,
        preferred: selected,
        folded: chatsFolded,
        appFolded: (key) => foldedApps.split('\n').includes(chatAppFoldedKey({ key })),
        groupFolded: (id) => foldedGroups.split('\n').includes(ownGroupFoldedKey({ id })),
        threadsOf: (chat) => chatBoard(chats, chat.id).threads,
        moreChats: (part) => partOpen(chatsMoreKey(part)),
        quiet: filtering || shownProject !== null,
        sort,
        needOf: (chat) => workGroup(chat, rowGoal(chat)),
      }),
    [
      mine,
      chats,
      shownHosts,
      inAppOn,
      selected,
      chatsFolded,
      foldedApps,
      foldedGroups,
      partOpen,
      filtering,
      shownProject,
      sort,
    ],
  )
  const channelKind = useChannelKinds(
    chatsPart.rows.flatMap((row) =>
      row.kind === 'chats-group' && row.group.kind === 'chat-app' ? [row.group.host] : [],
    ),
  )
  // A thread marked done leaves its project (and Pinned) for one Done section at the bottom.
  const { open, done } = useMemo(() => splitDone(chatsPart.rest), [chatsPart.rest])
  // The same threads as `done`, for each host to count and page its own.
  const doneFilter = (host: string): DoneFilter => {
    const leads = chats.filter(
      (chat) =>
        isConversation(chat) &&
        shownHosts.includes(chat.computerId) &&
        !(isInAppChat(chat) && inAppOn(chat.computerId) === false),
    )
    const inView = (projectId: string) => inIdentityView(identityOfProject(identities, host, projectId), only)
    return {
      list: shownProject === null ? 'threads' : 'all',
      ...(shownProject === null
        ? {
            roots: startedAway([
              {
                tasks: leads,
                work: Object.fromEntries(leads.map((chat) => [chat.id, chatBoard(chats, chat.id).threads])),
              },
            ]),
          }
        : {}),
      ...(inAppOn(host) === false ? { inAppChats: false } : {}),
      ...(shownProject === null && !only
        ? {}
        : {
            projects: [
              ...projects.flatMap((entry) =>
                entry.computerId === host && (shownProject === null || entry.name === shownProject) && inView(entry.id)
                  ? [entry.id.slice(host.length + 1)]
                  : [],
              ),
              ...(shownProject === null && inView(STANDALONE) ? [STANDALONE] : []),
            ],
          }),
    }
  }
  const older = useDoneList({
    key: JSON.stringify([shownProject, only]),
    hosts: shownHosts,
    threads: done,
    choice: partOpen(DONE_KEY),
    filterOf: doneFilter,
  })
  const live = scoped
  // Each status lists only threads not marked done, so it counts only those: a failed thread marked done is dealt with.
  const unfinished = live.filter((x) => !x.doneAt)
  const counted = (status: StatusFilter) => unfinished.filter((x) => x.status === status).length
  const chips: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'all', label: t.homeAll, count: live.length },
    { key: 'running', label: t.homeRunning, count: counted('running') },
    { key: 'needs-input', label: t.homeWaiting, count: counted('needs-input') },
    { key: 'failed', label: t.homeFailed, count: counted('failed') },
  ]
  // Only the filters that would list something, without counts: the sections below already show what each holds.
  const filterChips = chips.filter((chip) => chip.key === 'all' || chip.key === filter || chip.count > 0)

  // One flat, virtualized list: labels, chats and section heads are each a row, drawn full width.
  const rows = useMemo(() => {
    const out: HomeRow[] = []
    const group = (key: string, items: HomeRow[], gap = 0) =>
      items.forEach((row, i) =>
        out.push({
          ...row,
          key: `${key}:${row.key}`,
          gap: i === 0 ? gap : 0,
        } as HomeRow),
      )
    for (const row of chatsPart.rows)
      out.push(
        row.kind === 'conversation'
          ? { key: `chats:${row.chat.id}`, kind: 'chat', chat: row.chat, inChats: true }
          : row.kind === 'chats-fold'
            ? {
                kind: 'fold',
                fold: row.fold,
                place: 'chats',
                moreKey: chatsMoreKey(row.key),
                doneKey: '',
                key: `chats-fold-part:${row.key}`,
              }
            : row.kind === 'chats-group'
              ? { ...row, key: `chats-group:${row.group.key}` }
              : row.kind === 'own-group'
                ? { ...row, key: `own-group:${row.group.id}` }
                : { ...row, key: row.kind },
      )
    const { pinned, unpinned } = pinnedSplit(open, sort, () => true)
    if (pinned.length) {
      out.push({ key: 'label:pinned', kind: 'label', text: 'Pinned' })
      group(
        'pinned',
        pinned.map(
          (x) =>
            ({
              key: x.id,
              kind: 'chat',
              chat: x,
            }) as HomeRow,
        ),
      )
    }
    if (filtering) {
      // A status filter answers "which threads are …?", so it is one flat list, each row naming its project.
      const recent = recentThreads(unpinned, historyLimit)
      if (recent.threads.length) {
        out.push({
          key: 'label:recent',
          kind: 'label',
          text: chips.find((chip) => chip.key === filter)?.label ?? t.homeAll,
        })
        group(
          'recent',
          listOrder(recent.threads, sort).map((chat) => ({ key: chat.id, kind: 'chat', chat }) as HomeRow),
        )
        if (recent.more) group('more', [{ key: 'more', kind: 'more', count: unpinned.length - recent.threads.length }])
      }
      return out
    }
    // Otherwise open threads list newest first in one list, whatever their project, each row saying what it needs, as
    // on the desktop. A recurring routine shows its newest run, with older ones folded in unless they are unread or
    // need something; opening the rest lists every run.
    const unread = new Set(
      Object.values(store.notices).flatMap((notices) =>
        notices.flatMap((notice) => (notice.kind === 'done' && notice.sessionId ? [notice.sessionId] : [])),
      ),
    )
    const runs = collapseRoutineRuns(unpinned, (chat) => !!chat.sessionId && unread.has(chat.sessionId))
    // What needs the person, works or waits for room is never held back.
    const keep = (chat: Chat) => staysInView(chat, rowGoal(chat))
    // Folded runs are held back too, so opening shows them as well.
    const list = pickedThreadList(
      {
        open: unpinned,
        atRest: runs.visible.filter((chat, index) => index < THREADS_SHOWN || keep(chat)),
        done: older.part,
      },
      { moreLive: partOpen(OPEN_KEY), doneOpen: partOpen(DONE_KEY) },
    )
    const all = list.live.length === unpinned.length
    // One flat Threads section, as on the desktop: open threads, then the line that holds the rest and the done ones.
    if (unpinned.length || older.part.total) out.push({ key: 'label:open', kind: 'label', text: 'Threads' })
    group('open', [
      ...list.live.map(
        (chat) =>
          ({
            key: chat.id,
            kind: 'chat',
            chat,
            earlierRuns: all ? undefined : runs.earlierRuns[chat.id],
          }) as HomeRow,
      ),
      ...(list.fold
        ? [
            {
              key: 'fold',
              kind: 'fold',
              fold: list.fold,
              place: 'threads',
              moreKey: OPEN_KEY,
              doneKey: DONE_KEY,
            } as HomeRow,
          ]
        : []),
    ])
    group('done', [
      ...list.done.map((chat) => ({ key: chat.id, kind: 'chat', chat }) as HomeRow),
      ...(list.doneLine ? [{ key: 'more', kind: 'done-more', line: list.doneLine } as HomeRow] : []),
      ...(older.missing.length ? [{ key: 'missing', kind: 'done-missing', hosts: older.missing } as HomeRow] : []),
    ])
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    chatsPart.rows,
    open,
    sort,
    older.part,
    older.missing,
    historyLimit,
    filtering,
    filter,
    merged,
    projects,
    identities,
    identityView,
    computers,
    partOpen,
    t,
    scoped,
    store.language,
    store.notices,
    chats,
  ])
  // A list read again says so once, on whatever heading leads: Chats while it shows, else the Threads label, else the
  // first label (only pinned or filtered threads), else a chat app's heading (chats off and nothing below them).
  const syncAt = (
    rows.find((row) => row.kind === 'chats-head') ??
    rows.find((row) => row.key === 'label:open') ??
    rows.find((row) => row.kind === 'label') ??
    rows.find((row) => row.kind === 'chats-group')
  )?.key
  const syncNote = (key: string) =>
    refreshing && key === syncAt ? (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={say('Catching up on projects and threads…')}
        accessibilityLiveRegion="polite"
        style={{ flexShrink: 1 }}
      >
        <T size={font.caption} tone="text2" numberOfLines={1}>
          {say('Syncing…')}
        </T>
      </View>
    ) : undefined
  const renderRow = (row: HomeRow) => {
    if (row.kind === 'label')
      return (
        <SectionLabel
          right={
            syncNote(row.key) ??
            (row.right ? (
              <T size={font.caption} tone="text2">
                {translate(store.language, row.right)}
              </T>
            ) : undefined)
          }
        >
          {translate(store.language, row.text)}
        </SectionLabel>
      )
    const body =
      row.kind === 'chat' ? (
        <ChatRow
          chat={row.chat}
          earlierRuns={row.earlierRuns}
          inChats={row.inChats}
          appKind={row.chat.channel ? channelKind(row.chat.computerId, row.chat.channel.id) : undefined}
          queued={queued.get(row.chat.id)}
          oneHost={!merged}
          selectable
        />
      ) : row.kind === 'fold' ? (
        <ThreadFoldLine
          fold={row.fold}
          place={row.place}
          of={say(row.place === 'chats' ? 'Projects' : 'Threads')}
          onMore={() => toggle(row.moreKey)}
          onDone={() => toggle(row.doneKey)}
        />
      ) : row.kind === 'done-more' ? (
        <MoreDoneLine line={row.line} of={say('Threads')} onPress={older.more} />
      ) : row.kind === 'done-missing' ? (
        <MissingDone hosts={row.hosts} />
      ) : row.kind === 'chats-head' ? (
        <ChatsHead
          host={row.host}
          folded={row.folded}
          attention={row.attention}
          onStart={newWork.startChat}
          right={syncNote(row.key)}
        />
      ) : row.kind === 'chats-group' ? (
        <ChatAppHead
          group={row.group}
          count={row.count}
          folded={row.folded}
          attention={row.attention}
          hostName={row.namesHost ? computers.find((host) => host.id === row.group.host)?.name : undefined}
          kind={channelKind(row.group.host, row.group.channelId)}
          right={syncNote(row.key)}
        />
      ) : row.kind === 'own-group' ? (
        <OwnGroupHead group={row.group} count={row.count} folded={row.folded} attention={row.attention} />
      ) : row.kind === 'chats-start' ? (
        <StartChatRow onStart={newWork.startChat} />
      ) : row.kind === 'more' ? (
        <MoreLine
          words={(count) => foldText.more({ count: row.count, working: 0, open: false }, count)}
          place="threads"
          of={say('Threads')}
          onPress={() => setHistoryLimit((limit) => limit + 20)}
        />
      ) : null
    // Full width, as a phone list: space and headings part its sections, never a line.
    return (
      <View
        style={{
          marginTop: row.gap,
          paddingTop: row.gap ? space.xs : 0,
        }}
      >
        {body}
      </View>
    )
  }

  const say = (text: string, values?: Record<string, string | number>) => translate(store.language, text, values)
  const pickedActions: HeaderAction[] = [
    ...(picked.some(
      (chat) =>
        chat.status !== 'archived' &&
        store.isOnline(chat.computerId) &&
        store.computers.find((host) => host.id === chat.computerId)?.access !== 'viewer',
    )
      ? [
          {
            label: say('Change model…'),
            icon: SlidersHorizontal,
            symbol: 'slider.horizontal.3',
            onPress: () => {
              setBulkModelChats(picked)
              threadSelection.clear()
            },
          } as const,
        ]
      : []),
    ...(bulk.writable(picked)
      ? ([
          {
            label: say('Archive selected'),
            icon: Archive,
            symbol: 'archivebox',
            onPress: () => void bulk.archive(picked),
          },
          {
            label: say('Delete selected…'),
            icon: Trash2,
            symbol: 'trash',
            danger: true,
            onPress: () => void bulk.remove(picked),
          },
        ] as const)
      : []),
  ]
  const searchLabel = newWork.chats ? t.search : say('Search threads')
  const openSearch = () => router.push('/search')
  // Android starts a thread from its floating button, which leaves the bar room for both.
  const android = Platform.OS === 'android'
  const listActions: HeaderAction[] = [
    { label: searchLabel, icon: Search, symbol: 'magnifyingglass', onPress: openSearch },
    { label: say('Sort'), icon: ArrowUpDown, symbol: 'arrow.up.arrow.down', onPress: () => setSorting(true) },
  ]
  const header = selection.on ? (
    <Header
      back={false}
      title={picked.length ? say('{0} selected', { 0: picked.length }) : say('Select threads')}
      right={
        <>
          {bulk.writable(picked) ? (
            <HeaderButton
              actionId="select-done"
              icon={Check}
              label={say('Mark selected done')}
              systemIcon="checkmark.circle"
              onPress={() => void bulk.markDone(picked)}
            />
          ) : null}
          {pickedActions.length ? (
            <HeaderMenu label={say('More')} actions={menuOf(pickedActions)} onPress={() => setMenuOpen(true)} />
          ) : null}
          <HeaderButton
            actionId="select-cancel"
            icon={X}
            label={say('Cancel selection')}
            systemIcon="xmark"
            onPress={() => threadSelection.clear()}
          />
        </>
      }
    />
  ) : null
  return (
    <Screen>
      {header ?? (
        <Header
          back={false}
          large
          scrollEdge
          collapsed={edge.scrolled}
          title={say('Work')}
          right={
            android ? (
              <>
                <HeaderButton
                  actionId="sort-threads"
                  icon={ArrowUpDown}
                  label={say('Sort')}
                  systemIcon="arrow.up.arrow.down"
                  onPress={() => setSorting(true)}
                />
                <HeaderButton
                  actionId="search"
                  icon={Search}
                  label={searchLabel}
                  systemIcon="magnifyingglass"
                  onPress={openSearch}
                />
              </>
            ) : (
              <>
                <HeaderButton
                  actionId="new-thread"
                  icon={Plus}
                  label={newWork.label}
                  systemIcon="plus"
                  onPress={newWork.press}
                />
                <HeaderMenu label={say('More')} actions={menuOf(listActions)} onPress={() => setMenuOpen(true)} />
              </>
            )
          }
        />
      )}
      <HeaderActionsSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={selection.on ? say('{0} selected', { 0: picked.length }) : say('Work')}
        actions={selection.on ? pickedActions : listActions}
      />
      <Sheet open={sorting} onClose={() => setSorting(false)} title={say('Sort')}>
        <SheetGroup footer={say('Dragged order is the same on every device that sorts by dragging.')}>
          <SheetOption
            title={say('Sort automatically')}
            selected={sort === 'auto'}
            onPress={() => {
              store.setDraft(THREAD_SORT_KEY, 'auto')
              setSorting(false)
            }}
          />
          <SheetOption
            title={say('Sort by dragging')}
            selected={sort === 'manual'}
            onPress={() => {
              if (sort !== 'manual') startManualOrder(() => latest(), onHosts, shownHosts, inAppOn, selected)
              store.setDraft(THREAD_SORT_KEY, 'manual')
              setSorting(false)
            }}
          />
        </SheetGroup>
        {sort === 'manual' ? (
          <SheetGroup>
            <SheetOption
              icon={ArrowUpDown}
              title={say('Arrange…')}
              onPress={() => {
                setSorting(false)
                router.push('/arrange')
              }}
            />
          </SheetGroup>
        ) : null}
      </Sheet>
      <PageLegendList
        ref={edge.ref}
        fullWidth
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item: row }) => renderRow(row)}
        getItemType={(row) => row.kind}
        estimatedItemSize={60}
        contentInsetAdjustmentBehavior="automatic"
        // Room below the last row: for Android's floating New thread button, and on iOS the same clearance above the
        // floating tab bar as the other tabs' lists, so the last row never ends under the bar's glass.
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl * 2 }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        // Read further down, the rows on screen stay put when the threads change above them, as they do all at once
        // when the person comes back from a thread. At the top a new thread shows at the top as it arrives.
        maintainVisibleContentPosition={edge.scrolled ? { data: true } : undefined}
        refreshControl={<PullRefresh refreshing={pulling} onRefresh={pullToRefresh} />}
        ListHeaderComponent={
          <>
            <LargeTitle>{say('Work')}</LargeTitle>
            <WorkPinned />
            {!merged && pc?.status === 'online' ? <FirstRunCard computerId={pc.id} /> : null}
            {!merged && pc?.status === 'online' && pc.busy ? (
              <View
                accessibilityRole="text"
                style={{
                  margin: space.l,
                  marginBottom: 0,
                  padding: space.m,
                  borderRadius: radius.m,
                  backgroundColor: c.fill,
                  flexDirection: 'row',
                  gap: space.m,
                }}
              >
                <Hourglass size={16} color={c.text2} />
                <T size={font.control} tone="text2" style={{ flex: 1, lineHeight: 19 }}>
                  {say('Host busy · catching up. This is what it last sent; it answers again by itself.')}
                </T>
              </View>
            ) : null}
            {!merged && pc?.status === 'revoked' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t.pair}
                onPress={() => {
                  router.push('/pair')
                }}
                style={{
                  margin: space.l,
                  marginBottom: 0,
                  padding: space.m,
                  borderRadius: radius.m,
                  backgroundColor: c.fill,
                  flexDirection: 'row',
                  gap: space.m,
                }}
              >
                <Unlink size={16} color={c.text2} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T size={font.control} weight="600">
                    {t.revokedTitle}
                  </T>
                  <T size={font.control} tone="text2" style={{ lineHeight: 19 }}>
                    {t.revokedHint}
                  </T>
                  <T size={font.control} tone="accent" weight="600">
                    {t.pair}
                  </T>
                </View>
              </Pressable>
            ) : null}
            <>
              {/* The row leads with the host once there is one to choose, then identities, then the status filters
                    once a status other than All has threads; with nothing to choose it is not drawn. */}
              {filterChips.length > 1 || multi || identityList.length || projectList.length > 1 ? (
                <HScroll
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  style={{ flexGrow: 0 }}
                  contentContainerStyle={{
                    paddingHorizontal: space.l,
                    paddingTop: space.m,
                    paddingBottom: space.xs,
                    gap: space.s,
                  }}
                >
                  {multi ? <HostChip all={merged} onAll={setAllHosts} /> : null}
                  {projectList.length > 1 ? (
                    <Chip
                      label={shownProject ?? say('All repositories')}
                      accessibilityLabel={say('Repository: {0}', { 0: shownProject ?? say('All repositories') })}
                      selected={shownProject !== null}
                      onPress={() => setPickingProject(true)}
                    />
                  ) : null}
                  {/* The project filtered to, by name: its settings, on the selected host's copy when there are several. */}
                  {settingsProject ? (
                    <Chip
                      label={say('Repository settings')}
                      icon={SlidersHorizontal}
                      onPress={() => router.push(projectSettingsHref(settingsProject))}
                    />
                  ) : null}
                  {identityList.map((identity) => (
                    <Chip
                      key={identity.key}
                      label={translate(store.language, 'Only {name}', { name: identity.label })}
                      selected={only?.key === identity.key}
                      onPress={() =>
                        store.setDraft(IDENTITY_VIEW_KEY, only?.key === identity.key ? 'all' : `only:${identity.key}`)
                      }
                    />
                  ))}
                  {filterChips.length > 1 ? (
                    <Chip
                      label={chips.find((chip) => chip.key === filter)?.label ?? t.homeAll}
                      accessibilityLabel={say('Status')}
                      selected={filter !== 'all'}
                      chevron
                      onPress={() => setPickingStatus(true)}
                    />
                  ) : null}
                </HScroll>
              ) : null}
            </>
            <View style={{ height: space.s }} />
            <OfflineHostsLine
              {...offline}
              floating
              note={say('Messages and new threads wait in the outbox until it is back.')}
            />
          </>
        }
        ListHeaderComponentStyle={{ zIndex: 2, elevation: 2 }}
        ListFooterComponent={
          <>
            {(filtering || shownProject !== null) && !mine.length ? (
              <Nothing
                icon={Search}
                title={t.homeNoMatch}
                detail=""
                action={
                  <Button
                    kind="ghost"
                    title={t.homeClearFilters}
                    onPress={() => {
                      setFilter('all')
                      setProject(null)
                    }}
                  />
                }
              />
            ) : null}
            {filtering || shownProject !== null || mine.length ? null : sync === 'loading' ? (
              // A first read with no threads known yet: rows the height of a thread's, after the loading rule's delay.
              <LoadingLine label={say('Catching up on threads…')} />
            ) : (
              <Nothing
                icon={sync === 'offline' ? WifiOff : ThreadGlyph}
                title={sync === 'offline' ? say('Host is offline') : t.empty}
                detail=""
              />
            )}
          </>
        }
      />

      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}

      <Sheet open={pickingStatus} onClose={() => setPickingStatus(false)} title={say('Status')}>
        <SheetGroup>
          {filterChips.map((chip) => (
            <SheetOption
              key={chip.key}
              title={chip.label}
              selected={filter === chip.key}
              onPress={() => {
                setPickingStatus(false)
                setFilter(chip.key)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>

      <PickSheet open={pickingProject} onClose={() => setPickingProject(false)} title={say('Repository')}>
        <SheetGroup>
          {[null, ...projectList].map((name) => (
            <SheetOption
              key={name ?? ''}
              title={name ?? say('All repositories')}
              selected={shownProject === name}
              onPress={() => {
                setPickingProject(false)
                setProject(name)
              }}
            />
          ))}
        </SheetGroup>
      </PickSheet>

      {selection.on ? null : (
        <FloatingActionButton
          icon={newWork.chats ? Plus : NewThreadGlyph}
          label={newWork.label}
          onPress={newWork.press}
        />
      )}
      {newWork.sheet}
      <BulkModelSheet
        target={bulkModelChats ? { kind: 'selection', chats: bulkModelChats } : null}
        open={!!bulkModelChats}
        onClose={() => setBulkModelChats(null)}
      />
    </Screen>
  )
}
