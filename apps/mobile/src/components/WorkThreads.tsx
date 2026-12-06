import { translate } from '@ramu/shared/i18n'
import { projectIdentity, useHostsIdentities } from '../runtime/identities'
import { recentThreads } from '../runtime/recentThreads'
import { identityChoices, identityOfProject, splitDone } from '../runtime/threadGroups'
import { collapseRoutineRuns } from '@ramu/shared/chat/routineRuns'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { groupByState, isRamuChat, threadState } from '@ramu/shared/workThreads'
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView as HScroll,
  StyleSheet,
  View,
} from 'react-native'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
  Folder,
  FolderGit2,
  MessagesSquare,
  Search,
  MemoryStick,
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
import type { Chat, MobileProject } from '../runtime/types'
import { useT } from '../i18n'
import { Header, HeaderButton, LargeTitle, Screen, useScrolledUnderBar, PageLegendList } from './Screen'

import { HostResources } from './HostResources'
import { WorkLive } from './LiveCard'
import { FloatingActionButton } from './FloatingActionButton'
import { ChatRow } from './ChatRow'
import { ProjectActionsSheet } from './ChatActions'
import { Disclosure, animateLayout } from './Motion'
import { Chip, IconButton, Row, SectionLabel, Sheet, T, tap } from './ui'
import { TopFade } from './Glass'
import { useTabActions } from './Overlays'
import { HostChip } from './HostChip'
import { useBulkThreadActions } from './BulkThreadActions'
import { threadSelection, useThreadSelection } from '../runtime/threadSelection'
import { threadsSync } from '../runtime/threadsSync'
import { useDelayedStatus } from '../runtime/useDelayedStatus'
import { SyncLine } from './WorkingLine'

type Position = { first?: boolean; last?: boolean; gap?: number }
type HomeRow = { key: string } & Position &
  (
    | { kind: 'label'; text: string; right?: string }
    | { kind: 'chat'; chat: Chat; divider?: boolean; earlierRuns?: number }
    | { kind: 'done'; count: number; closed: boolean }
    | { kind: 'projects'; count: number; closed: boolean }
    | { kind: 'project'; project: MobileProject; divider?: boolean }
    // `group` set: show the rest of one section (or fewer again); unset: more of the flat filtered list.
    | { kind: 'more'; group?: string; hidden?: number }
    // Finished threads the hosts hold back, read a page at a time.
    | { kind: 'older'; count: number }
  )

/** Threads Ready for review and Idle show before "Show more"; ones that need you or are working always show. */
const PER_SECTION = 5
/** Done threads shown once the Done section is opened, before "Show more". */
const DONE_PAGE = 10
const DONE_KEY = 'section:done'
const PROJECTS_KEY = 'section:projects'

/** Which identity's threads this phone shows: all (default) or `only:<id>`. */
const IDENTITY_VIEW_KEY = 'pref-device:identityView'

/**
 * Work → Threads: open threads by what they need (Needs you, Working, Ready for review, Idle) across projects, each row
 * naming its project, then Done and the projects themselves, with Work's tabs under the title.
 */
export function WorkThreads({ tabs }: { tabs: ReactNode }) {
  const { c } = useTheme()
  const t = useT()
  const router = useRouter()
  const edge = useScrolledUnderBar(40)
  const store = useStore()
  const { projects, selected, computers, outbox: allOutbox } = store
  // Ramu's chat is the Ramu tab, never a row here.
  const chats = useMemo(() => store.chats.filter((chat) => !isRamuChat(chat)), [store.chats])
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
  const actions = useTabActions()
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
  const [resourcesOpen, setResourcesOpen] = useState(false)

  type StatusFilter = 'all' | 'running' | 'needs-input' | 'failed' | 'archived'
  const { filter: initialFilter } = useLocalSearchParams<{ filter?: string }>()
  const [filter, setFilter] = useState<StatusFilter>(initialFilter === 'archived' ? 'archived' : 'all')
  const [projectMenu, setProjectMenu] = useState<MobileProject | null>(null)
  // Folded sections and sections showing all their threads, by key.
  // Done and Projects start folded, as on the desktop: they stay reachable without crowding the threads.
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set([DONE_KEY, PROJECTS_KEY]))
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const toggle = (set: typeof setCollapsed, key: string) => {
    tap()
    animateLayout()
    set((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
  // In each host's own order, the one the desktop shows, with hosts in the order this phone lists them: a host read
  // again moves to the end of the store's list, which must not move its projects here.
  const projectList = useMemo(() => {
    const hostRank = new Map(computers.map((computer, index) => [computer.id, index]))
    return projects
      .filter((p) => merged || p.computerId === selected)
      .sort((a, b) => (hostRank.get(a.computerId) ?? 0) - (hostRank.get(b.computerId) ?? 0))
  }, [computers, projects, merged, selected])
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
    mine.length > 0 || projectList.length > 0,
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

  // One flat, virtualized list: labels, chats, section heads and projects are each a row, drawn full width.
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
            ...shown.map((chat, i) => ({ key: chat.id, kind: 'chat', chat, divider: i > 0 }) as HomeRow),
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
    const sectionOf = (chat: Chat) => threadState(chat.status) ?? ''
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
    const sections = groupByState(
      listed.filter((chat) => ofIdentity(chat.computerId, chat.projectId)),
      { limit: PER_SECTION, expanded },
    )
    for (const section of sections) {
      // Folded runs count toward a section's "Show more", so a section holding folded runs can still open them.
      const hidden = section.hidden + (expanded.has(section.key) ? 0 : (folded.get(section.key) ?? 0))
      out.push({ key: `label:${section.key}`, kind: 'label', text: section.label, right: String(section.total) })
      group(`state:${section.key}`, [
        ...section.threads.map(
          (chat, i) =>
            ({
              key: chat.id,
              kind: 'chat',
              chat,
              divider: i > 0,
              earlierRuns: expanded.has(section.key) ? undefined : runs.earlierRuns[chat.id],
            }) as HomeRow,
        ),
        ...(hidden || (expanded.has(section.key) && section.total > PER_SECTION)
          ? [{ key: 'more', kind: 'more', group: section.key, hidden } as HomeRow]
          : []),
      ])
    }
    pushDone(sections.length ? space.m : 0)
    // The projects stay one tap away, empty ones too, for their menu: new thread, files, terminal, rename and the rest.
    const shownProjects = projectList.filter((project) => ofIdentity(project.computerId, project.id))
    if (shownProjects.length) {
      const closed = collapsed.has(PROJECTS_KEY)
      group(
        'projects',
        [
          { key: 'head', kind: 'projects', count: shownProjects.length, closed } as HomeRow,
          ...(closed ? [] : shownProjects).map(
            (project, i) => ({ key: project.id, kind: 'project', project, divider: i > 0 }) as HomeRow,
          ),
        ],
        sections.length || done.length ? space.m : 0,
      )
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [mount only] by design; the values it reads beyond these are current as of that run
  }, [
    pinned,
    unpinned,
    done,
    olderDone,
    projectList,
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
  const newChat = (projectId: string) => router.push({ pathname: '/new', params: { project: projectId } })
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
                <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.7 }] }} />
                <T size={font.caption} tone="muted">
                  {say('Syncing…')}
                </T>
              </View>
            ) : row.right ? (
              <T size={font.caption} tone="muted">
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
          <CircleCheck size={16} color={c.soft} strokeWidth={1.8} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <T weight="600">{translate(store.language, 'Done')}</T>
              <Disclosure open={!row.closed} size={13} color={c.muted} />
            </View>
            {row.closed ? (
              <T size={font.caption} tone="muted">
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
          <T size={font.control} tone="muted">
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
          <T size={font.control} tone="muted">
            {row.group
              ? row.hidden
                ? translate(store.language, 'Show {count} more', { count: row.hidden })
                : translate(store.language, 'Show fewer')
              : translate(store.language, 'Show more threads')}
          </T>
        </Row>
      ) : row.kind === 'projects' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.projects}
          accessibilityState={{ expanded: !row.closed }}
          onPress={() => toggle(setCollapsed, PROJECTS_KEY)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            paddingHorizontal: space.l,
            minHeight: 52,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <Folder size={16} color={c.soft} strokeWidth={1.8} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <T weight="600">{t.projects}</T>
              <Disclosure open={!row.closed} size={13} color={c.muted} />
            </View>
            {row.closed ? (
              <T size={font.caption} tone="muted">
                {String(row.count)}
              </T>
            ) : null}
          </View>
        </Pressable>
      ) : (
        (() => {
          const p = row.project
          const identity = projectIdentity(identities.get(p.computerId) ?? null, p.id)
          const hostName = merged ? computers.find((computer) => computer.id === p.computerId)?.name : undefined
          const detail = [
            hostName,
            identity?.name,
            p.kind === 'workspace' ? translate(store.language, '{count} repos', { count: p.repos.length }) : undefined,
          ]
            .filter(Boolean)
            .join(' · ')
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${t.projectActions} · ${p.name}`}
              onPress={() => {
                tap()
                setProjectMenu(p)
              }}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.m,
                paddingLeft: space.l,
                paddingRight: space.s,
                minHeight: 52,
                borderTopWidth: row.divider ? StyleSheet.hairlineWidth : 0,
                borderTopColor: c.line,
                backgroundColor: pressed ? c.pressed : 'transparent',
              })}
            >
              {p.kind === 'workspace' ? (
                <Folder size={16} color={c.soft} strokeWidth={1.8} />
              ) : (
                <FolderGit2 size={16} color={c.soft} strokeWidth={1.8} />
              )}
              <View style={{ flex: 1, minWidth: 0 }}>
                <T numberOfLines={1}>{p.name}</T>
                {detail ? (
                  <T size={font.caption} tone="muted" numberOfLines={1}>
                    {detail}
                  </T>
                ) : null}
              </View>
              <IconButton
                icon={SquarePen}
                label={translate(store.language, 'New thread in {project}', { project: p.name })}
                size={32}
                tone="muted"
                onPress={() => newChat(p.id)}
              />
            </Pressable>
          )
        })()
      )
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
  // Material puts a top bar's actions after the title, so on Android they join Search and Settings on the right.
  const hostTools = (
    <>
      {/* What each host's threads hold in memory, and Stop: the desktop's status-bar Resources. */}
      {computers.some((host) => (merged || host.id === selected) && host.access !== 'viewer') ? (
        <HeaderButton
          actionId="tab-resources"
          icon={MemoryStick}
          label={say('Resources')}
          systemIcon="memorychip"
          onPress={() => setResourcesOpen(true)}
        />
      ) : null}
    </>
  )
  return (
    <Screen>
      {header ?? (
        <Header
          back={false}
          large
          scrollEdge
          collapsed={edge.scrolled}
          title={say('Work')}
          // Usage and Resources lead the bar: with Search and Settings on the right there is room for the centred
          // title once the large one scrolls away, which iOS hides when the buttons crowd it.
          left={Platform.OS === 'android' ? undefined : hostTools}
          right={
            <>
              {Platform.OS === 'android' ? hostTools : null}
              {actions}
              {/* Android starts one from the floating button, as Material apps do. */}
              {Platform.OS === 'android' ? null : (
                <HeaderButton
                  actionId="new-thread"
                  icon={SquarePen}
                  label={t.newChat}
                  systemIcon="square.and.pencil"
                  onPress={() => router.push('/new')}
                />
              )}
            </>
          }
        />
      )}
      <PageLegendList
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
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={pullToRefresh} tintColor={c.muted} />}
        ListHeaderComponent={
          <>
            <LargeTitle>{say('Work')}</LargeTitle>
            {tabs}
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
                <WifiOff size={16} color={c.muted} />
                <T size={font.control} tone="muted" style={{ flex: 1, lineHeight: 19 }}>
                  {t.offlineHint}
                </T>
              </View>
            ) : null}
            {!merged && pc?.status === 'revoked' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityHint={t.pair}
                onPress={() => {
                  tap()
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
                <Unlink size={16} color={c.muted} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T size={font.control} weight="600">
                    {t.revokedTitle}
                  </T>
                  <T size={font.control} tone="muted" style={{ lineHeight: 19 }}>
                    {t.revokedHint}
                  </T>
                  <T size={font.control} tone="accent" weight="600">
                    {t.pair}
                  </T>
                </View>
              </Pressable>
            ) : null}

            {/* The row leads with the host, then the list switch, then the filters once there is something to filter. */}
            <HScroll
              horizontal
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ paddingHorizontal: space.l, paddingTop: space.m, gap: space.s }}
            >
              <HostChip all={merged} onAll={multi ? setAllHosts : undefined} />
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
              {chips
                .filter((chip) => chip.key === 'all' || chip.key === filter || chip.count > 0)
                .map((chip) => (
                  <Chip
                    key={chip.key}
                    label={chip.label}
                    count={chip.count}
                    selected={filter === chip.key}
                    onPress={() => setFilter(chip.key)}
                  />
                ))}
            </HScroll>
            <WorkLive host={merged ? null : selected} />
          </>
        }
        ListHeaderComponentStyle={{ zIndex: 2, elevation: 2 }}
        ListFooterComponent={
          <>
            {filtering && !mine.length ? (
              <View style={{ alignItems: 'center', padding: space.xl * 2, gap: space.m }}>
                <Search size={26} color={c.placeholder} />
                <T tone="muted">{t.homeNoMatch}</T>
                <Pressable
                  onPress={() => {
                    tap()
                    setFilter('all')
                  }}
                >
                  <T tone="accent" weight="500">
                    {t.homeClearFilters}
                  </T>
                </Pressable>
              </View>
            ) : null}
            {filtering || mine.length || projectList.length ? null : sync === 'loading' ? (
              <View style={{ alignItems: 'center', padding: space.xl * 2 }}>
                <SyncLine what="threads" />
              </View>
            ) : (
              <View style={{ alignItems: 'center', padding: space.xl * 2, gap: space.m }}>
                {sync === 'offline' ? (
                  <WifiOff size={28} color={c.placeholder} />
                ) : (
                  <MessagesSquare size={28} color={c.placeholder} />
                )}
                <T tone="muted">{sync === 'offline' ? say('Host is offline') : t.empty}</T>
              </View>
            )}
          </>
        }
      />

      {Platform.OS === 'ios' ? null : <TopFade visible={edge.scrolled} />}
      {projectMenu ? <ProjectActionsSheet project={projectMenu} open onClose={() => setProjectMenu(null)} /> : null}
      <Sheet open={resourcesOpen} onClose={() => setResourcesOpen(false)} title={say('Resources')}>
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
