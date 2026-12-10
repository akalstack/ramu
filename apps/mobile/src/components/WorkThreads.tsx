import type { LegendListRef } from '@legendapp/list/react-native'
import { Spinner } from './Spinner'
import { translate } from '@ramu/shared/i18n'
import { useHostsIdentities } from '../runtime/identities'
import { recentThreads } from '../runtime/recentThreads'
import { identityChoices, identityOfProject, splitDone } from '../runtime/threadGroups'
import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { groupByWork, workGroup } from '@ramu/shared/workGroups'
import { nestUnderParents, parentThreadId } from '@ramu/shared/workThreads'
import { NO_PROJECT } from '@ramu/shared/types'
import {
  BackHandler,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView as HScroll,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
  MessagesSquare,
  Search,
  ChevronDown,
  Plus,
  SquarePen,
  WifiOff,
  Unlink,
  X,
  Archive,
  Check,
  CircleCheck,
  Trash2,
} from '../icons'
import { font, radius, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import type { Chat, ComputerStatus } from '../runtime/types'
import { useSay, useT } from '../i18n'
import { Header, HeaderButton, LargeTitle, Screen, useScrolledUnderBar, PageLegendList } from './Screen'

import { HostResources } from './HostResources'
import { HostActivity } from './HostActivity'
import { WorkLive } from './LiveCard'
import { WorkPinned } from './WorkPinned'
import { FloatingActionButton } from './FloatingActionButton'
import { ChatRow } from './ChatRow'
import { Disclosure } from './Motion'
import { Button, Chip, ConnectionDot, Row, SectionLabel, Sheet, T } from './ui'
import { shortHostName } from '@ramu/shared/hostLabel'
import { Nothing } from './NeedsYouParts'
import { TopFade } from './Glass'
import { HostChip } from './HostChip'
import { SEARCH_HEIGHT } from './ListSearch'
import { useBulkThreadActions } from './BulkThreadActions'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { threadsSync } from '../runtime/threadsSync'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import { SyncLine } from './WorkingLine'

type Position = { first?: boolean; last?: boolean; gap?: number }
type HomeRow = { key: string } & Position &
  (
    | { kind: 'label'; text: string; right?: string }
    | { kind: 'chat'; chat: Chat; divider?: boolean; earlierRuns?: number; depth?: number }
    | { kind: 'done'; count: number; closed: boolean }
    // `group` set: show the rest of one section (or fewer again); unset: more of the flat filtered list.
    | { kind: 'more'; group?: string; hidden?: number }
    // Finished threads the hosts hold back, read a page at a time.
    | { kind: 'older'; count: number }
  )

/** A thread's place among one host's threads; a thread only nests under one on its own host. */
const threadKey = (chat: Chat) => `${chat.computerId}\u0000${chat.taskId}`
const parentKey = (chat: Chat) => {
  const parent = parentThreadId(chat)
  return parent ? `${chat.computerId}\u0000${parent}` : undefined
}

/** Threads Ready to land and Idle show before "Show more"; ones that need you, run or wait for room always show. */
const PER_SECTION = 5
/** Done threads shown once the Done section is opened, before "Show more". */
const DONE_PAGE = 10
const DONE_KEY = 'section:done'

/** Which identity's threads this phone shows: all (default) or `only:<id>`. */
const IDENTITY_VIEW_KEY = 'pref-device:identityView'

/**
 * The Threads tab: the hosts' cards, then open threads by what they need (Needs you, Running, Waiting for room, Ready
 * to land, Idle) across projects, each row naming its project, then Chat apps and Done. **Hosts** at the top left
 * opens each host's resources and disk; `hostsOpen` opens it at once, for a link that asks for the hosts. Projects and
 * their menus are in New thread's project picker, as on the desktop.
 */
export function WorkThreads({ hostsOpen = false }: { hostsOpen?: boolean }) {
  const { c } = useTheme()
  // The first read's progress line sits about where the empty list's note will.
  const emptyHeight = Math.round(useWindowDimensions().height * 0.6)
  const t = useT()
  const router = useRouter()
  const edge = useScrolledUnderBar<LegendListRef>(40)
  const store = useStore()
  const { projects, selected, computers, outbox: allOutbox } = store
  const chats = store.chats
  // With several hosts the list merges all of them by default; picking one host shows just that host.
  const multi = computers.length > 1
  const [allHosts, setAllHosts] = useState(true)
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
  const [resourcesOpen, setResourcesOpen] = useState(hostsOpen)
  useEffect(() => {
    if (hostsOpen) setResourcesOpen(true)
  }, [hostsOpen])

  type StatusFilter = 'all' | 'running' | 'needs-input' | 'failed' | 'archived'
  // Settings links here with `filter=archived` to show archived threads.
  const { filter: linked } = useLocalSearchParams<{ filter?: string }>()
  const linkedFilter = (value: string | undefined): StatusFilter => (value === 'archived' ? value : 'all')
  const [filter, setFilter] = useState<StatusFilter>(() => linkedFilter(linked))
  // Folded sections and sections showing all their threads, by key.
  // Done starts folded, as on the desktop: it stays reachable without crowding the threads.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set([DONE_KEY]))
  // The tab stays mounted, so a link followed while it is open is applied here rather than on mount.
  const [seenLink, setSeenLink] = useState(linked)
  if (linked !== seenLink) {
    setSeenLink(linked)
    if (linked) setFilter(linkedFilter(linked))
  }
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (set: typeof setCollapsed, key: string) => {
    // A group opens at once: this list is toggled many times a day, and the rows are virtualised.
    set((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
  const scoped = useMemo(() => chats.filter((x) => merged || x.computerId === selected), [chats, selected, merged])
  const mine = useMemo(() => {
    return scoped
      .filter((x) =>
        filter === 'archived'
          ? x.status === 'archived'
          : x.status !== 'archived' && (filter === 'all' || x.status === filter),
      )
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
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

  // Grouping and narrowing by identity, once the shown hosts have two or more; search still finds every thread.
  const shownHosts = useMemo(
    () => (merged ? computers.map((computer) => computer.id) : [selected]),
    [merged, computers, selected],
  )
  const identities = useHostsIdentities(shownHosts)
  const identityList = identityChoices(identities, shownHosts)
  const identityView = identityList ? (store.drafts?.[IDENTITY_VIEW_KEY] ?? 'all') : 'all'
  const only = identityView.startsWith('only:') ? identityView.slice(5) : null
  const identityOf = (computerId: string, projectId: string | null | undefined) =>
    identityOfProject(identities, computerId, projectId)
  // A thread marked done leaves its project (and Pinned) for one Done section at the bottom; archived ones list as they are.
  const { open, done } = useMemo(
    () => (filter === 'archived' ? { open: mine, done: [] } : splitDone(mine)),
    [mine, filter],
  )
  // Hosts that hold back older finished threads; the Done section counts them and reads them a page at a time.
  const olderDone = useMemo(
    () =>
      filter === 'archived'
        ? []
        : (merged ? store.computers.map((computer) => computer.id) : [selected])
            .map((id) => ({ id, count: store.doneRemaining[id] ?? 0 }))
            .filter((host) => host.count > 0),
    [filter, merged, store.computers, store.doneRemaining, selected],
  )
  const { pinned, unpinned } = useMemo(() => {
    const isPinned = (x: Chat) => x.pinnedAt !== null && filter !== 'archived'
    return {
      pinned: open.filter(isPinned).sort((a, b) => b.pinnedAt! - a.pinnedAt!),
      unpinned: open.filter((x) => !isPinned(x)),
    }
  }, [open, filter])
  const live = scoped.filter((x) => x.status !== 'archived')
  // Each status lists only threads not marked done, so it counts only those: a failed thread marked done is dealt with.
  const unfinished = live.filter((x) => !x.doneAt)
  const counted = (status: StatusFilter) => unfinished.filter((x) => x.status === status).length
  const chips: { key: StatusFilter; label: string; count: number }[] = [
    { key: 'all', label: t.homeAll, count: live.length },
    { key: 'running', label: t.homeRunning, count: counted('running') },
    { key: 'needs-input', label: t.homeWaiting, count: counted('needs-input') },
    { key: 'failed', label: t.homeFailed, count: counted('failed') },
    { key: 'archived', label: t.homeArchived, count: scoped.filter((x) => x.status === 'archived').length },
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
          first: i === 0,
          last: i === items.length - 1,
          gap: i === 0 ? gap : 0,
        } as HomeRow),
      )
    if (pinned.length) {
      out.push({ key: 'label:pinned', kind: 'label', text: 'Pinned' })
      group(
        'pinned',
        pinned.map(
          (x, i) =>
            ({
              key: x.id,
              kind: 'chat',
              chat: x,
              divider: i > 0,
            }) as HomeRow,
        ),
      )
    }
    // Finished threads keep their one section in every arrangement, as the desktop lists them in recent mode too.
    const pushDone = (gap: number) => {
      if (done.length) {
        const closed = collapsed.has(DONE_KEY)
        const all = expanded.has(DONE_KEY)
        const shown = closed ? [] : all ? done : done.slice(0, DONE_PAGE)
        const older = olderDone.reduce((sum, host) => sum + host.count, 0)
        group(
          'done',
          [
            { key: 'head', kind: 'done', count: done.length + older, closed } as HomeRow,
            // Finished helpers sit under the finished thread that started them, as in the sections above.
            ...nestUnderParents(shown, threadKey, parentKey).map(
              ({ thread: chat, depth }, i) => ({ key: chat.id, kind: 'chat', chat, depth, divider: i > 0 }) as HomeRow,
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
          recent.threads.map((chat, i) => ({ key: chat.id, kind: 'chat', chat, divider: i > 0 }) as HomeRow),
        )
        if (recent.more) group('more', [{ key: 'more', kind: 'more' }])
      }
      return out
    }
    // Otherwise open threads list by what they need, whatever their project, so what needs you is always on top.
    // A recurring routine shows its newest run, with older ones folded in unless they are unread or need something;
    // opening a section fully (Show more) lists every run, as on the desktop.
    const unread = new Set(
      Object.values(store.notices).flatMap((notices) =>
        notices.flatMap((notice) => (notice.kind === 'done' && notice.sessionId ? [notice.sessionId] : [])),
      ),
    )
    const runs = collapseRoutineRuns(unpinned, (chat) => !!chat.sessionId && unread.has(chat.sessionId))
    const shownRuns = new Set(runs.visible)
    const goalOf = (chat: Chat) => chat.goal && { ...chat.goal, verifying: !!chat.goal.claim }
    const sectionOf = (chat: Chat) => workGroup(chat, goalOf(chat))
    const listed = unpinned.filter((chat) => shownRuns.has(chat) || expanded.has(sectionOf(chat)))
    const folded = new Map<string, number>()
    for (const chat of unpinned)
      if (!shownRuns.has(chat) && !expanded.has(sectionOf(chat)))
        folded.set(sectionOf(chat), (folded.get(sectionOf(chat)) ?? 0) + 1)
    // Narrowed to one identity, threads of another identity's projects leave the list.
    const ofIdentity = (computerId: string, projectId: string | null | undefined) => {
      const identity = identityOf(computerId, projectId)
      return !only || !identity || identity === only
    }
    // A chat app's conversation thread idles between messages for as long as the app is linked, so idle ones gather
    // under Chat apps after the other sections instead of crowding Idle, as on the desktop.
    const conversation = (chat: Chat) => chat.projectId === NO_PROJECT && !!chat.channel && sectionOf(chat) === 'idle'
    const mine = listed.filter((chat) => ofIdentity(chat.computerId, chat.projectId))
    const conversations = mine.filter(conversation)
    const sections = groupByWork(
      mine.filter((chat) => !conversation(chat)),
      { limit: PER_SECTION, expanded, goalOf },
    )
    for (const section of sections) {
      // Folded runs count toward a section's "Show more", so a section holding folded runs can still open them.
      const hidden = section.hidden + (expanded.has(section.key) ? 0 : (folded.get(section.key) ?? 0))
      // A heading names its section; the rows under it are the count.
      out.push({ key: `label:${section.key}`, kind: 'label', text: section.label })
      group(`state:${section.key}`, [
        // A thread sits under the thread that started it when both are in this section, as on the desktop.
        ...nestUnderParents(section.threads, threadKey, parentKey).map(
          ({ thread: chat, depth }, i) =>
            ({
              key: chat.id,
              kind: 'chat',
              chat,
              depth,
              divider: i > 0,
              earlierRuns: expanded.has(section.key) ? undefined : runs.earlierRuns[chat.id],
            }) as HomeRow,
        ),
        ...(hidden || (expanded.has(section.key) && section.total > PER_SECTION)
          ? [{ key: 'more', kind: 'more', group: section.key, hidden } as HomeRow]
          : []),
      ])
    }
    if (conversations.length) {
      out.push({ key: 'label:chat-apps', kind: 'label', text: 'Chat apps' })
      group(
        'chat-apps',
        conversations.map((chat, i) => ({ key: chat.id, kind: 'chat', chat, divider: i > 0 }) as HomeRow),
      )
    }
    pushDone(sections.length || conversations.length ? space.m : 0)
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    pinned,
    unpinned,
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
  // A list read again says so beside its first heading, where it covers nothing and nothing moves for it.
  const firstLabel = rows.find((row) => row.kind === 'label')?.key
  const renderRow = (row: HomeRow) => {
    if (row.kind === 'label')
      return (
        <SectionLabel
          right={
            refreshing && row.key === firstLabel ? (
              <View
                accessible
                accessibilityRole="text"
                accessibilityLabel={say('Syncing threads…')}
                accessibilityLiveRegion="polite"
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
              >
                <Spinner size="small" color={c.text2} style={{ transform: [{ scale: 0.7 }] }} />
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
          divider={row.divider}
          earlierRuns={row.earlierRuns}
          depth={row.depth}
          queued={queued.get(row.chat.id)}
          selectable
        />
      ) : row.kind === 'done' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={translate(store.language, 'Done')}
          accessibilityState={{ expanded: !row.closed }}
          onPress={() => toggle(setCollapsed, DONE_KEY)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            paddingHorizontal: space.l,
            minHeight: 52,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <CircleCheck size={16} color={c.text2} strokeWidth={1.8} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <T weight="600">{translate(store.language, 'Done')}</T>
              <Disclosure open={!row.closed} size={13} color={c.text2} />
            </View>
            {row.closed ? (
              <T size={font.caption} tone="text2">
                {translate(store.language, '{count} threads', { count: row.count })}
              </T>
            ) : null}
          </View>
        </Pressable>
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
    // Full width, as a phone list: a project's header starts its section, and a hairline closes off the one above.
    return (
      <View
        style={{
          marginTop: row.gap,
          paddingTop: row.gap ? space.xs : 0,
          borderTopWidth: row.gap ? StyleSheet.hairlineWidth : 0,
          borderTopColor: c.line,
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
  // Settings lives under More. The host line under the title opens each host's memory, processor and disk, what its
  // threads hold, and Stop: the desktop's hosts footer.
  const hostLine = (
    <HostLine
      label={merged || !pc ? say('All hosts') : shortHostName(pc.name)}
      status={merged ? undefined : pc?.status}
      onPress={() => setResourcesOpen(true)}
    />
  )
  return (
    <Screen>
      {header ?? (
        <Header
          back={false}
          large
          scrollEdge
          collapsed={edge.scrolled}
          title={say('Threads')}
          // New thread stands alone on the right; Search sits under the title. Android starts a thread from the
          // floating button, as Material apps do.
          right={
            Platform.OS === 'android' ? undefined : (
              <HeaderButton
                actionId="new-thread"
                icon={Plus}
                label={t.newChat}
                systemIcon="plus"
                onPress={() => router.push('/new')}
              />
            )
          }
        />
      )}
      <PageLegendList
        ref={edge.ref}
        fullWidth
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item: row }) => renderRow(row)}
        getItemType={(row) => row.kind}
        estimatedItemSize={60}
        contentInsetAdjustmentBehavior="automatic"
        // Room below the last row for Android's floating New thread button.
        contentContainerStyle={{ paddingBottom: Platform.OS === 'android' ? 96 : space.xl }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={c.text2} />}
        ListHeaderComponent={
          <>
            <LargeTitle>{say('Threads')}</LargeTitle>
            {hostLine}
            <SearchEntry label={t.search} onPress={() => router.push('/search')} />
            <WorkPinned />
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
              {filterChips.length > 1 || multi || identityList ? (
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
                  {filterChips.map((chip) => (
                    <Chip
                      key={chip.key}
                      label={chip.label}
                      selected={filter === chip.key}
                      onPress={() => setFilter(chip.key)}
                    />
                  ))}
                </HScroll>
              ) : null}
              <WorkLive host={merged ? null : selected} />
              <HostActivity host={merged ? null : selected} />
            </>
          </>
        }
        ListHeaderComponentStyle={{ zIndex: 2, elevation: 2 }}
        ListFooterComponent={
          <>
            {filtering && !mine.length ? (
              <Nothing
                icon={Search}
                title={t.homeNoMatch}
                detail=""
                action={<Button kind="ghost" title={t.homeClearFilters} onPress={() => setFilter('all')} />}
              />
            ) : null}
            {filtering || mine.length ? null : sync === 'loading' ? (
              <View
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: space.xl * 2,
                  minHeight: emptyHeight,
                }}
              >
                <SyncLine what="threads" />
              </View>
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
      <Sheet open={resourcesOpen} onClose={() => setResourcesOpen(false)} title={say('Hosts')}>
        {resourcesOpen ? (
          <HostResources host={merged ? null : selected} onClose={() => setResourcesOpen(false)} />
        ) : null}
      </Sheet>

      {selection.on ? null : (
        <FloatingActionButton icon={SquarePen} label={t.newChat} onPress={() => router.push('/new')} />
      )}
    </Screen>
  )
}

/** Search every host's threads: drawn as the app's search field, opening the search page where typing happens. */
function SearchEntry({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <Pressable
      accessibilityRole="search"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.s,
        marginHorizontal: space.l,
        marginTop: space.xs,
        marginBottom: space.s,
        height: SEARCH_HEIGHT,
        paddingHorizontal: space.m,
        borderRadius: radius.full,
        backgroundColor: c.fill,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      <Search size={16} color={c.text2} />
      <T size={font.body} tone="text3" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  )
}

/** The host under the Threads title, with its connection, opening Hosts: where you are, one tap from what it holds. */
function HostLine({ label, status, onPress }: { label: string; status?: ComputerStatus; onPress: () => void }) {
  const { c } = useTheme()
  const say = useSay()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={say('Hosts')}
      accessibilityValue={{ text: label }}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: space.s,
        marginHorizontal: space.l,
        marginBottom: space.s,
        opacity: pressed ? 0.6 : 1,
      })}
    >
      {status ? <ConnectionDot status={status} /> : null}
      <T size={font.control} tone="text2" numberOfLines={1}>
        {label}
      </T>
      <ChevronDown size={14} color={c.text2} />
    </Pressable>
  )
}
