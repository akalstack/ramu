import { LoadingLine } from './LoadingLine'
import type { LegendListRef } from '@legendapp/list/react-native'
import { translate } from '@ramu/shared/i18n'
import { IDENTITY_VIEW_KEY, useHostsIdentities } from '../runtime/identities'
import { recentThreads } from '../runtime/recentThreads'
import {
  chatThreadsFoldedKey,
  chatsRows,
  identityChoices,
  identityOfProject,
  inIdentityView,
  splitDone,
  type ChatRowThreads,
  pinnedSplit,
} from '../runtime/threadGroups'
import type { ChatThreadsMore } from '@ramu/shared/chat/threadFold'
import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { staysInView, workGroup } from '@ramu/shared/workGroups'
import { firstNested, nestUnderParents, parentThreadId } from '@ramu/shared/workThreads'
import { chatAppsToOpen, type ConversationGroup } from '@ramu/shared/chat/conversations'
import { BackHandler, Platform, Pressable, ScrollView as HScroll, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { projectSettingsHref } from '../runtime/projectSettingsModel'
import { listOrder } from '@ramu/shared/chat/threadOrder'
import { startManualOrder, THREAD_SORT_KEY, threadSortOf } from '../runtime/threadSort'
import { isArchivedThread } from '@ramu/shared/archivedThreads'
import {
  ArrowUpDown,
  MessagesSquare,
  Search,
  Plus,
  SquarePen,
  WifiOff,
  Hourglass,
  Unlink,
  X,
  Archive,
  Check,
  CircleCheck,
  SlidersHorizontal,
  Trash2,
} from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useLatestStore, useStore } from '../runtime/store'
import type { Chat } from '../runtime/types'
import { useT } from '../i18n'
import { Header, HeaderButton, LargeTitle, Screen, useScrolledUnderBar, PageLegendList } from './Screen'

import { WorkPinned } from './WorkPinned'
import { FloatingActionButton } from './FloatingActionButton'
import { CHAT_THREAD_INDENT, ChatRow, ChatThreadGuide } from './ChatRow'
import { Disclosure } from './Motion'
import { Button, Chip, Row, SectionLabel, Sheet, T } from './ui'
import { TouchRow } from './TouchRow'
import { FirstRunCard } from './FirstRunCard'
import { SheetGroup, SheetOption } from './SheetOptions'
import { inProject, projectChoices } from '../runtime/threadProjects'
import { rowGoal } from '../runtime/rowGoal'
import { Nothing } from './NeedsYouParts'
import { TopFade } from './Glass'
import { HostChip } from './HostChip'
import { showsHost } from '@ramu/shared/chat/threadRowFact'
import { useBulkThreadActions } from './BulkThreadActions'
import { BulkModelSheet } from './BulkModelSheet'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { threadsSync } from '../runtime/threadsSync'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import {
  CHATS_FOLDED_KEY,
  ChatAppHead,
  ChatsHead,
  chatAppFoldedKey,
  StartChatRow,
  useChannelKinds,
  useInAppChat,
  useNewWork,
} from './ChatsSection'
import { PullRefresh } from './PullRefresh'

type Position = { gap?: number }
type HomeRow = { key: string } & Position &
  (
    | { kind: 'label'; text: string; right?: string }
    | {
        kind: 'chat'
        chat: Chat
        earlierRuns?: number
        depth?: number
        inChats?: boolean
        underChat?: boolean
        threads?: ChatRowThreads
        namesProject?: boolean
        otherHost?: boolean
      }
    // The quieter threads under a chat, behind one row.
    | { kind: 'chat-more'; chat: Chat; more: ChatThreadsMore }
    // A chat's own "N done" row, one level in under it.
    | { kind: 'chat-done'; chat: Chat; count: number; open: boolean }
    // A list's older idle chats, behind one row.
    | { kind: 'chats-more'; part: string; hidden: number }
    | { kind: 'done'; count: number; closed: boolean }
    // `group` set: show the rest of one section (or fewer again); unset: more of the flat filtered list.
    | { kind: 'more'; group?: string; hidden?: number }
    // Finished threads the hosts hold back, read a page at a time.
    | { kind: 'older'; count: number }
    | { kind: 'chats-head'; host: string; folded: boolean; attention: 'needs-you' | 'running' | null }
    | {
        kind: 'chats-group'
        group: ConversationGroup<Chat>
        count: number
        folded: boolean
        attention: 'needs-you' | 'running' | null
        namesHost: boolean
      }
    | { kind: 'chats-start'; host: string }
  )

/** A thread's place among one host's threads; a thread only nests under one on its own host. */
const threadKey = (chat: Chat) => `${chat.computerId}\u0000${chat.taskId}`
const parentKey = (chat: Chat) => {
  const parent = parentThreadId(chat)
  return parent ? `${chat.computerId}\u0000${parent}` : undefined
}

/** Open threads shown before "Show more"; ones that need you, run or wait for room always show. */
const OPEN_LIMIT = 10
const OPEN_KEY = 'open'
/** Done threads shown once the Done section is opened, before "Show more". */
const DONE_PAGE = 10
const DONE_KEY = 'section:done'
/** Where a chat's done threads show, in the same set as the sections showing all their threads. */
const chatDoneKey = (chat: Chat) => `chat-done:${chat.computerId}:${chat.taskId}`
/** The same for the waiting, stopped and finished ones behind its "more" row. */
const chatMoreKey = (chat: Chat) => `chat-more:${chat.computerId}:${chat.taskId}`
/** The same for a list's older idle chats behind its own Show more. */
const chatsMoreKey = (part: string) => `chats-more:${part}`

/** A quiet row under a chat's threads, on the chat's guide: its "more" row and its "N done" row. */
function ChatThreadsToggle({ label, open, onPress }: { label: string; open: boolean; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <TouchRow
      height={36}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: open }}
      onPress={onPress}
      style={(pressed) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        paddingLeft: space.l + CHAT_THREAD_INDENT,
        paddingRight: space.l,
        minHeight: 36,
        backgroundColor: pressed ? c.pressed : 'transparent',
      })}
    >
      <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
        {label}
      </T>
      <Disclosure open={open} size={12} color={c.text2} />
      <ChatThreadGuide />
    </TouchRow>
  )
}

/**
 * The Threads tab: the hosts' cards, then Chats (chats in the app and chat apps' conversations), then Threads: open
 * threads newest first across projects, each row naming its project and what it needs, and done ones behind one
 * "N done" row at its foot, as on the desktop. **Hosts** at the top left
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
  const { projects, selected, computers, outbox: allOutbox } = store
  const chats = store.chats
  // With several hosts the list merges all of them by default; picking one host shows just that host, remembered on
  // this device, and New starts there since picking it selects it.
  const multi = showsHost(computers.length)
  const allHosts = store.drafts?.[ONE_HOST_KEY] !== '1'
  const setAllHosts = (all: boolean) => store.setDraft(ONE_HOST_KEY, all ? '0' : '1')
  const merged = multi && allHosts
  // A message being delivered to a connected computer is in the outbox for a moment; only stuck ones (offline or uncertain) belong here.
  const outbox = allOutbox.filter(
    (o) =>
      o.state !== 'accepted' &&
      (merged || o.computerId === selected) &&
      (o.state === 'uncertain' ||
        o.state === 'refused' ||
        computers.find((x) => x.id === o.computerId)?.status !== 'online'),
  )
  // Messages waiting to reach a host are counted on their thread's row, which opens the thread where each can be edited
  // or cancelled; a thread not created yet is its own row, saying it waits to send.
  const queued = new Map<string, { count: number; attention: boolean }>()
  for (const item of outbox) {
    if (item.kind === 'chat') continue
    const known = queued.get(item.chatId) ?? { count: 0, attention: false }
    queued.set(item.chatId, {
      count: known.count + 1,
      attention: known.attention || item.state === 'uncertain' || item.state === 'refused',
    })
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
  const [loadingOlder, setLoadingOlder] = useState(false)

  type StatusFilter = 'all' | 'running' | 'needs-input' | 'failed'
  const [filter, setFilter] = useState<StatusFilter>('all')
  // Folded sections and sections showing all their threads, by key.
  // Done starts folded, as on the desktop: it stays reachable without crowding the threads.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set([DONE_KEY]))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (set: typeof setCollapsed, key: string) => {
    // A group opens at once: this list is toggled many times a day, and the rows are virtualised.
    set((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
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
  const identityList = identityChoices(identities, shownHosts)
  const identityView = identityList ? (store.drafts?.[IDENTITY_VIEW_KEY] ?? 'all') : 'all'
  const only = identityView.startsWith('only:') ? identityView.slice(5) : null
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
  const [sorting, setSorting] = useState(false)
  const { drafts, setDraft } = store
  const chatsFolded = drafts?.[CHATS_FOLDED_KEY] === '1'
  // The folded chat app groups as one value, so typing a draft elsewhere does not build the list again.
  const foldedApps = Object.keys(drafts ?? {})
    .filter((key) => key.startsWith(chatAppFoldedKey({ key: '' })) && drafts[key] === '1')
    .join('\n')
  const foldedThreads = Object.keys(drafts ?? {})
    .filter((key) => key.startsWith('pref-device:chat-threads-folded:') && drafts[key] === '1')
    .join('\n')
  // A thread that finished stays with the live ones until it is opened, which clears the host's finished notice.
  const unopenedKeys = Object.keys(store.notices)
    .flatMap((host) =>
      (store.notices[host] ?? [])
        .filter((notice) => notice.kind === 'done')
        .map((notice) => `${host}:${notice.sessionId}`),
    )
    .join('\n')
  const unopened = useCallback(
    (chat: Chat) => !!chat.sessionId && unopenedKeys.split('\n').includes(`${chat.computerId}:${chat.sessionId}`),
    [unopenedKeys],
  )
  const chatsPart = useMemo(
    () =>
      chatsRows(mine, {
        hostOf: (chat) => chat.computerId,
        hosts: shownHosts,
        inAppOn,
        preferred: selected,
        folded: chatsFolded,
        appFolded: (key) => foldedApps.split('\n').includes(chatAppFoldedKey({ key })),
        threadsFolded: (host, id) => foldedThreads.split('\n').includes(chatThreadsFoldedKey(host, id)),
        doneOpen: (host, id) => expanded.has(`chat-done:${host}:${id}`),
        allOpen: (host, id) => expanded.has(`chat-more:${host}:${id}`),
        moreChats: (part) => expanded.has(chatsMoreKey(part)),
        fresh: (chat) => unopened(chat),
        quiet: filtering || shownProject !== null,
        sort,
        needOf: (chat) => workGroup(chat, rowGoal(chat)),
      }),
    [
      mine,
      shownHosts,
      inAppOn,
      selected,
      chatsFolded,
      foldedApps,
      foldedThreads,
      expanded,
      filtering,
      shownProject,
      sort,
      unopened,
    ],
  )
  // A folded chat app's group opens by itself when a chat inside starts needing the person.
  const neededBefore = useRef(new Map<string, ReadonlySet<string>>())
  useEffect(() => {
    for (const key of chatAppsToOpen(neededBefore.current, chatsPart.apps)) setDraft(chatAppFoldedKey({ key }), '0')
  }, [chatsPart.apps, setDraft])
  // So do a chat's folded threads when one of them starts needing the person.
  const threadsNeededBefore = useRef(new Map<string, ReadonlySet<string>>())
  useEffect(() => {
    for (const key of chatAppsToOpen(threadsNeededBefore.current, chatsPart.chats)) setDraft(key, '0')
  }, [chatsPart.chats, setDraft])
  const channelKind = useChannelKinds(
    chatsPart.rows.flatMap((row) =>
      row.kind === 'chats-group' && row.group.kind === 'chat-app' ? [row.group.host] : [],
    ),
  )
  // A thread marked done leaves its project (and Pinned) for one Done section at the bottom.
  const { open, done } = useMemo(() => splitDone(chatsPart.rest), [chatsPart.rest])
  // Hosts that hold back older finished threads; the Done section counts them and reads them a page at a time.
  const olderDone = useMemo(
    () =>
      (merged ? store.computers.map((computer) => computer.id) : [selected])
        .map((id) => ({ id, count: store.doneRemaining[id] ?? 0 }))
        .filter((host) => host.count > 0),
    [merged, store.computers, store.doneRemaining, selected],
  )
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
    // Space after a chat's threads says where they end.
    let under = false
    for (const row of chatsPart.rows) {
      const child =
        row.kind === 'chat-more' || row.kind === 'chat-done' || (row.kind === 'conversation' && row.depth > 0)
      const gap = under && !child ? space.xs : 0
      under = child
      out.push(
        row.kind === 'conversation'
          ? {
              gap,
              key: `chats:${row.chat.id}`,
              kind: 'chat',
              chat: row.chat,
              depth: row.depth,
              inChats: row.depth === 0,
              underChat: row.depth > 0,
              ...(row.threads ? { threads: row.threads } : {}),
              ...(row.namesProject ? { namesProject: true } : {}),
              ...(row.otherHost ? { otherHost: true } : {}),
            }
          : row.kind === 'chat-more'
            ? { ...row, key: `chats-more:${row.chat.id}` }
            : row.kind === 'chats-more'
              ? { kind: 'chats-more', part: row.key, hidden: row.hidden, gap, key: `chats-more-part:${row.key}` }
              : row.kind === 'chat-done'
                ? { ...row, gap, key: `chats-done:${row.chat.id}` }
                : row.kind === 'chats-group'
                  ? { ...row, gap, key: `chats-group:${row.group.key}` }
                  : { ...row, gap, key: row.kind },
      )
    }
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
    // Finished threads keep their one section in every arrangement, as the desktop lists them in recent mode too.
    const pushDone = (gap: number) => {
      if (done.length) {
        const older = olderDone.reduce((sum, host) => sum + host.count, 0)
        // A single done thread shows on its own, since a "1 done" row takes the same room and hides it.
        const folds = done.length + older > 1
        const closed = folds && collapsed.has(DONE_KEY)
        const all = expanded.has(DONE_KEY)
        const shown = closed ? [] : all ? done : done.slice(0, DONE_PAGE)
        group(
          'done',
          [
            ...(folds ? [{ key: 'head', kind: 'done', count: done.length + older, closed } as HomeRow] : []),
            // Finished helpers sit under the finished thread that started them, as in the sections above.
            ...nestUnderParents(shown, threadKey, parentKey).map(
              ({ thread: chat, depth }) => ({ key: chat.id, kind: 'chat', chat, depth }) as HomeRow,
            ),
            ...(!closed && done.length > DONE_PAGE
              ? [{ key: 'more', kind: 'more', group: DONE_KEY, hidden: all ? 0 : done.length - DONE_PAGE } as HomeRow]
              : []),
            ...(!closed && older && (all || done.length <= DONE_PAGE)
              ? [{ key: 'older', kind: 'older', count: older } as HomeRow]
              : []),
          ],
          gap,
        )
      }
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
        if (recent.more) group('more', [{ key: 'more', kind: 'more' }])
      }
      return out
    }
    // Otherwise open threads list newest first in one list, whatever their project, each row saying what it needs, as
    // on the desktop. A recurring routine shows its newest run, with older ones folded in unless they are unread or
    // need something; Show more lists every run.
    const unread = new Set(
      Object.values(store.notices).flatMap((notices) =>
        notices.flatMap((notice) => (notice.kind === 'done' && notice.sessionId ? [notice.sessionId] : [])),
      ),
    )
    const runs = collapseRoutineRuns(unpinned, (chat) => !!chat.sessionId && unread.has(chat.sessionId))
    const shownRuns = new Set(runs.visible)
    const all = expanded.has(OPEN_KEY)
    // What needs the person, works or waits for room is never folded behind Show more.
    const keep = (chat: Chat) => staysInView(chat, rowGoal(chat))
    // A thread sits under the thread that started it, as on the desktop.
    const nested = nestUnderParents(
      unpinned.filter((chat) => all || shownRuns.has(chat)),
      threadKey,
      parentKey,
    )
    const shown = all ? nested : firstNested(nested, OPEN_LIMIT, keep)
    // Folded runs count toward Show more, so it can open them too.
    const hidden = all ? 0 : nested.length - shown.length + unpinned.filter((chat) => !shownRuns.has(chat)).length
    // One Threads section, as on the desktop: open threads, then the done ones folded behind one row at its foot.
    if (nested.length || done.length) out.push({ key: 'label:open', kind: 'label', text: 'Threads' })
    if (nested.length) {
      group('open', [
        ...shown.map(
          ({ thread: chat, depth }) =>
            ({
              key: chat.id,
              kind: 'chat',
              chat,
              depth,
              earlierRuns: all ? undefined : runs.earlierRuns[chat.id],
            }) as HomeRow,
        ),
        ...(hidden || (all && nested.filter((row) => row.depth === 0).length > OPEN_LIMIT)
          ? [{ key: 'more', kind: 'more', group: OPEN_KEY, hidden } as HomeRow]
          : []),
      ])
    }
    pushDone(nested.length ? space.m : 0)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    chatsPart.rows,
    open,
    sort,
    done,
    olderDone,
    historyLimit,
    filtering,
    filter,
    merged,
    projects,
    identities,
    identityView,
    computers,
    collapsed,
    expanded,
    t,
    scoped,
    store.language,
    store.notices,
    store.chats,
  ])
  // A list read again says so on the Threads label, since syncing reads the threads: never under Chats, which leads the
  // list. Without a Threads label (only pinned or filtered threads) the first section's label says it instead.
  const firstLabel = (rows.find((row) => row.key === 'label:open') ?? rows.find((row) => row.kind === 'label'))?.key
  const renderRow = (row: HomeRow) => {
    if (row.kind === 'label')
      return (
        <SectionLabel
          right={
            refreshing && row.key === firstLabel ? (
              <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={say('Catching up on threads…')}
                accessibilityLiveRegion="polite"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <T size={font.caption} tone="text2">
                  {say('Syncing…')}
                </T>
              </View>
            ) : row.right ? (
              <T size={font.caption} tone="text2">
                {translate(store.language, row.right)}
              </T>
            ) : undefined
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
          depth={row.depth}
          inChats={row.inChats}
          underChat={row.underChat}
          namesProject={row.namesProject}
          otherHost={row.otherHost}
          threads={row.threads}
          queued={queued.get(row.chat.id)}
          oneHost={!merged}
          selectable
        />
      ) : row.kind === 'done' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translate(store.language, '{0} done', { 0: row.count })}
          accessibilityState={{ expanded: !row.closed }}
          onPress={() => toggle(setCollapsed, DONE_KEY)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            paddingHorizontal: space.l,
            minHeight: 44,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <CircleCheck size={16} color={c.text2} strokeWidth={1.8} />
          <T tone="text2">{translate(store.language, '{0} done', { 0: row.count })}</T>
          <Disclosure open={!row.closed} size={13} color={c.text2} />
        </Pressable>
      ) : row.kind === 'chat-more' ? (
        <ChatThreadsToggle
          label={row.more.open ? say('Show fewer') : say('+{0} more', { 0: row.more.count })}
          open={row.more.open}
          onPress={() => toggle(setExpanded, chatMoreKey(row.chat))}
        />
      ) : row.kind === 'chats-more' ? (
        <Row onPress={() => toggle(setExpanded, chatsMoreKey(row.part))} style={{ paddingVertical: 11 }}>
          <T size={font.control} tone="text2">
            {row.hidden ? say('Show {0} more', { 0: row.hidden }) : say('Show less')}
          </T>
        </Row>
      ) : row.kind === 'chat-done' ? (
        <ChatThreadsToggle
          label={say('{0} done', { 0: row.count })}
          open={row.open}
          onPress={() => toggle(setExpanded, chatDoneKey(row.chat))}
        />
      ) : row.kind === 'chats-head' ? (
        <ChatsHead
          host={row.host}
          folded={row.folded}
          attention={row.attention}
          chatsWithThreads={chatsPart.chats}
          onStart={newWork.startChat}
        />
      ) : row.kind === 'chats-group' ? (
        <ChatAppHead
          group={row.group}
          count={row.count}
          folded={row.folded}
          attention={row.attention}
          hostName={row.namesHost ? computers.find((host) => host.id === row.group.host)?.name : undefined}
          kind={channelKind(row.group.host, row.group.channelId)}
        />
      ) : row.kind === 'chats-start' ? (
        <StartChatRow onStart={newWork.startChat} />
      ) : row.kind === 'older' ? (
        <Row
          onPress={() => {
            if (loadingOlder) return
            setLoadingOlder(true)
            void Promise.all(olderDone.map((host) => store.loadOlderDone(host.id)))
              .catch(() => {})
              .finally(() => setLoadingOlder(false))
          }}
          style={{ paddingVertical: 11 }}
        >
          <T size={font.control} tone="text2">
            {loadingOlder
              ? translate(store.language, 'Loading…')
              : translate(store.language, 'Show {count} more', { count: row.count })}
          </T>
        </Row>
      ) : row.kind === 'more' ? (
        <Row
          onPress={() => (row.group ? toggle(setExpanded, row.group) : setHistoryLimit((limit) => limit + 20))}
          style={{ paddingVertical: 11 }}
        >
          <T size={font.control} tone="text2">
            {row.group
              ? row.hidden
                ? translate(store.language, 'Show {count} more', { count: row.hidden })
                : translate(store.language, 'Show fewer')
              : translate(store.language, 'Show more threads')}
          </T>
        </Row>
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
  const header = selection.on ? (
    <Header
      back={false}
      title={picked.length ? say('{0} selected', { 0: picked.length }) : say('Select threads')}
      right={
        <>
          {picked.some(
            (chat) =>
              chat.status !== 'archived' &&
              store.isOnline(chat.computerId) &&
              store.computers.find((host) => host.id === chat.computerId)?.access !== 'viewer',
          ) ? (
            <HeaderButton
              actionId="select-model"
              icon={SlidersHorizontal}
              label={say('Change model…')}
              systemIcon="slider.horizontal.3"
              onPress={() => {
                setBulkModelChats(picked)
                threadSelection.clear()
              }}
            />
          ) : null}
          {bulk.writable(picked) ? (
            <>
              <HeaderButton
                actionId="select-done"
                icon={Check}
                label={say('Mark selected done')}
                systemIcon="checkmark.circle"
                onPress={() => void bulk.markDone(picked)}
              />
              <HeaderButton
                actionId="select-archive"
                icon={Archive}
                label={say('Archive selected')}
                systemIcon="archivebox"
                onPress={() => void bulk.archive(picked)}
              />
              <HeaderButton
                actionId="select-delete"
                icon={Trash2}
                label={say('Delete selected…')}
                systemIcon="trash"
                onPress={() => void bulk.remove(picked)}
              />
            </>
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
          // Search and New thread sit on the right, so the list starts under the title. Android starts a thread from
          // the floating button, as Material apps do.
          right={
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
                label={newWork.chats ? t.search : say('Search threads')}
                systemIcon="magnifyingglass"
                onPress={() => router.push('/search')}
              />
              {Platform.OS === 'android' ? null : (
                <HeaderButton
                  actionId="new-thread"
                  icon={Plus}
                  label={newWork.label}
                  systemIcon="plus"
                  onPress={newWork.press}
                />
              )}
            </>
          }
        />
      )}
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
            {!merged && pc?.status === 'offline' ? (
              <View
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
                <WifiOff size={16} color={c.text2} />
                <T size={font.control} tone="text2" style={{ flex: 1, lineHeight: 19 }}>
                  {t.offlineHint}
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
              {filterChips.length > 1 || multi || identityList || projectList.length > 1 ? (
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
                      label={shownProject ?? say('All projects')}
                      accessibilityLabel={say('Project: {0}', { 0: shownProject ?? say('All projects') })}
                      selected={shownProject !== null}
                      onPress={() => setPickingProject(true)}
                    />
                  ) : null}
                  {/* The project filtered to, by name: its settings, on the selected host's copy when there are several. */}
                  {settingsProject ? (
                    <Chip
                      label={say('Project settings')}
                      icon={SlidersHorizontal}
                      onPress={() => router.push(projectSettingsHref(settingsProject))}
                    />
                  ) : null}
                  {identityList ? (
                    <>
                      {identityList.map((identity) => (
                        <Chip
                          key={identity.id}
                          label={translate(store.language, 'Only {name}', { name: identity.name })}
                          selected={identityView === `only:${identity.id}`}
                          onPress={() =>
                            store.setDraft(
                              IDENTITY_VIEW_KEY,
                              identityView === `only:${identity.id}` ? 'all' : `only:${identity.id}`,
                            )
                          }
                        />
                      ))}
                    </>
                  ) : null}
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
                icon={sync === 'offline' ? WifiOff : MessagesSquare}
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

      <Sheet open={pickingProject} onClose={() => setPickingProject(false)} title={say('Project')}>
        <SheetGroup>
          {[null, ...projectList].map((name) => (
            <SheetOption
              key={name ?? ''}
              title={name ?? say('All projects')}
              selected={shownProject === name}
              onPress={() => {
                setPickingProject(false)
                setProject(name)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>

      {selection.on ? null : <FloatingActionButton icon={SquarePen} label={newWork.label} onPress={newWork.press} />}
      {newWork.sheet}
      <BulkModelSheet
        target={bulkModelChats ? { kind: 'selection', chats: bulkModelChats } : null}
        open={!!bulkModelChats}
        onClose={() => setBulkModelChats(null)}
      />
    </Screen>
  )
}
