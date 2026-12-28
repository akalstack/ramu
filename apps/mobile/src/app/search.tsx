import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Platform, View } from 'react-native'
import { Stack, useFocusEffect, useRouter } from 'expo-router'
import type { SearchBarCommands } from 'react-native-screens'
import type { ChatSearchHit } from '@ramu/shared/types'
import { mergedPullRequestRows, type MergedPullRequestRow } from '@ramu/shared/pullRequests'
import { Archive, ArrowRight, Check, FileText, GitPullRequest, Search, Settings } from '../icons'
import { ARCHIVED_PAGE, isArchivedThread } from '@ramu/shared/archivedThreads'
import { threadListOptions } from '@ramu/shared/doneThreads'
import type { Task } from '@ramu/shared/types'
import { archivedByText, archivedRows, nextArchivedCursor } from '../runtime/archivedThreads'
import { doneRows, nextDoneCursor, useSearchPages } from '../runtime/searchPages'
import { pullRequestCopy } from '../runtime/pullRequestCopy'
import { fileSearchThread, findPlaces, findPullRequests, findSettings, foundFiles } from '../runtime/searchEverywhere'
import { SEARCH_PLACES } from '../runtime/places'
import { settingsHref } from '../runtime/settingsModel'
import { font, space, useTheme } from '../theme'
import { Marked } from '../components/Marked'
import { ListSearch } from '../components/ListSearch'
import { OfflineHostsLine } from '../components/OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import { scoped, useStore } from '../runtime/store'
import { STANDALONE, type Chat } from '../runtime/types'
import { ago, useSay, useT } from '../i18n'
import { Header, PageLegendList, Screen } from '../components/Screen'
import { ChatRow, ROW_MARK } from '../components/ChatRow'
import { RowMark } from '../components/ThreadMark'
import { Nothing, Section } from '../components/NeedsYouParts'
import { Button, Row, T, Toggle } from '../components/ui'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'

const RECENT = 10
/** Message hits each host sends at a time. */
const MESSAGE_PAGE = 20
/** Finished threads this phone does not hold, from each host at a time. */
const DONE_FOUND = 20

type SearchRow =
  | { kind: 'head'; key: string; title: string; count: number }
  | { kind: 'chat'; key: string; chat: Chat }
  | { kind: 'hit'; key: string; chatId: string; title: string; hit: ChatSearchHit }
  | { kind: 'more'; key: string; title: string; busy: boolean; onPress: () => void }
  | { kind: 'done'; key: string; hostId: string; task: Task }
  | { kind: 'archived'; key: string; hostId: string; task: Task }
  | { kind: 'pull'; key: string; row: MergedPullRequestRow }
  | {
      kind: 'setting'
      key: string
      title: string
      hits: number[]
      page: string
      href: ReturnType<typeof settingsHref>
    }
  | { kind: 'place'; key: string; place: (typeof SEARCH_PLACES)[number] }
  | { kind: 'file'; key: string; chat: Chat; file: ReturnType<typeof foundFiles>[number] }

/**
 * Search across every paired computer, as the desktop's ⌘K: threads by title, last message, project or computer, what
 * was said in them, files of the thread worked in last, pull requests this phone has read, settings, and places to go.
 */
export default function SearchScreen() {
  const { c } = useTheme()
  const t = useT()
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  const [query, setQuery] = useState('')
  const [hits, setHits] = useState<{ query: string; computerId: string; hit: ChatSearchHit }[]>([])
  const search = useRef<SearchBarCommands>(null)
  // Focus after the search header attaches on every visit.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'web') return
      const frame = requestAnimationFrame(() => search.current?.focus())
      return () => {
        cancelAnimationFrame(frame)
        search.current?.blur()
      }
    }, []),
  )
  const multi = store.computers.length > 1
  const offline = {
    hosts: store.computers,
    away: useAwayHosts(store.computers),
    saved: (id: string) =>
      store.chats.some((chat) => chat.computerId === id)
        ? { at: store.computers.find((pc) => pc.id === id)?.lastSeen || null }
        : null,
  }
  const label = (computerId: string, projectId: string) =>
    [
      projectId === STANDALONE
        ? undefined
        : store.projects.find((p) => p.computerId === computerId && p.id === projectId)?.name,
      multi ? store.computers.find((pc) => pc.id === computerId)?.name : undefined,
    ]
      .filter(Boolean)
      .join(' · ')
  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    // Archived threads the phone holds (open ones) are found with Include archived, from their hosts, like the rest.
    const all = store.chats
      .filter((chat) => !chat.pending && chat.status !== 'archived')
      .sort((a, b) => b.lastActiveAt - a.lastActiveAt)
    if (!q) return all.slice(0, RECENT)
    return all.filter(
      (chat) =>
        chat.title.toLowerCase().includes(q) ||
        chat.preview.toLowerCase().includes(q) ||
        label(chat.computerId, chat.projectId).toLowerCase().includes(q) ||
        (store.computers.find((pc) => pc.id === chat.computerId)?.name ?? '').toLowerCase().includes(q),
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recomputes on [store.chats, store.projects, store.computers, q] by design; the values it reads beyond these are current as of that run
  }, [store.chats, store.projects, store.computers, q])
  // What was said inside threads, searched by each online computer.
  const online = store.computers
    .filter((pc) => pc.status === 'online')
    .map((pc) => pc.id)
    .join(',')
  // Each host's next page of message hits for the search they came from, so Show more messages continues every host
  // that has more, and a page for an earlier search is dropped.
  const [cursors, setCursors] = useState<{ query: string; next: Record<string, string> }>({ query: '', next: {} })
  const [loadingMore, setLoadingMore] = useState(false)
  // Archived threads are left out of search unless asked for; then each host that answers is asked for its own.
  const [includeArchived, setIncludeArchived] = useState(false)
  const asked = q.length < 2 ? '' : q
  const archived = useSearchPages(includeArchived ? asked : '', online, (hostId, held) =>
    store.invoke(hostId, 'tasks.archived', nextArchivedCursor(held), ARCHIVED_PAGE, q),
  )
  const archivedHits = archivedRows(archived.pages)
  // Threads finished long ago stay on their host, which finds them by title and project.
  const done = useSearchPages(asked, online, (hostId, held) =>
    store.invoke(hostId, 'tasks.donePage', nextDoneCursor(held), DONE_FOUND, { list: 'all', query: q }),
  )
  const chatOf = (hostId: string, taskId: string) =>
    store.chats.find((chat) => chat.computerId === hostId && chat.taskId === taskId)
  const doneHits = doneRows(done.pages, (hostId, taskId) => !!chatOf(hostId, taskId))
  // Threads with a matching message that this phone does not hold, by host and id, as their host names them.
  const [away, setAway] = useState<Record<string, Task>>({})
  const nameThreads = async (computerId: string, found: readonly ChatSearchHit[]) => {
    const missing = [...new Set(found.map((hit) => hit.taskId))].filter(
      (taskId) => !chatOf(computerId, taskId) && !away[`${computerId}:${taskId}`],
    )
    if (!missing.length) return
    const wanted = new Set(missing)
    const listed = await store.invoke(computerId, 'tasks.list', { ...threadListOptions(missing), recentDone: 0 })
    const named = listed.filter((task) => wanted.has(task.id)).map((task) => [`${computerId}:${task.id}`, task])
    setAway((current) => ({ ...current, ...Object.fromEntries(named) }))
  }
  const searchPage = (computerId: string, cursor: string | null) =>
    store
      .invoke(computerId, 'agent.searchMessagesPage', q, cursor, MESSAGE_PAGE)
      .catch(async (error: unknown) => {
        // A host too old to page answers its first page the old way, with nothing after it.
        if (cursor) throw error
        return { items: await store.invoke(computerId, 'agent.searchMessages', q), next: null }
      })
      .then((page) => {
        void nameThreads(computerId, page.items).catch(() => {})
        return { computerId, page }
      })
  useEffect(() => {
    setCursors({ query: q, next: {} })
    if (q.length < 2 || !online) {
      setHits([])
      return
    }
    let alive = true
    const timer = setTimeout(() => {
      void Promise.all(online.split(',').map((computerId) => searchPage(computerId, null).catch(() => null))).then(
        (pages) => {
          if (!alive) return
          const found = pages.filter((entry) => entry !== null)
          setHits(found.flatMap(({ computerId, page }) => page.items.map((hit) => ({ query: q, computerId, hit }))))
          setCursors({
            query: q,
            next: Object.fromEntries(
              found.flatMap(({ computerId, page }) => (page.next ? [[computerId, page.next]] : [])),
            ),
          })
        },
      )
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [q, online] by design; the values it reads beyond these are current as of that run
  }, [q, online])
  // Pull requests as this phone last read them on each host, so they are found without waiting on the network.
  const pullRows = useMemo(
    () =>
      q.length < 2
        ? []
        : mergedPullRequestRows(
            store.computers.map((pc) => ({
              host: pc.id,
              repositories: pullRequestCopy.read(pc.id, 'forge.allPullRequests', false, false) ?? [],
            })),
            store.computers.filter((pc) => pc.status === 'online').map((pc) => pc.id),
          ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again when a search starts or the hosts change
    [q.length < 2, store.computers],
  )
  // Files of the thread worked in last, listed once per search session and matched as the person types.
  const fileChat = useMemo(
    () => (q.length < 2 ? undefined : fileSearchThread(store.chats, new Set(online.split(',')))),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the thread is chosen when a search starts
    [q.length < 2, online],
  )
  const [threadFiles, setThreadFiles] = useState<{ key: string; files: { repoId: string; path: string }[] } | null>(
    null,
  )
  const fileKey = fileChat ? `${fileChat.computerId}\n${fileChat.taskId}` : ''
  useEffect(() => {
    if (!fileChat || threadFiles?.key === fileKey) return
    let alive = true
    void store.invoke(fileChat.computerId, 'files.all', fileChat.taskId).then(
      (files) => alive && setThreadFiles({ key: fileKey, files }),
      () => alive && setThreadFiles({ key: fileKey, files: [] }),
    )
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per thread
  }, [fileKey])
  const files = fileChat && threadFiles?.key === fileKey ? foundFiles(threadFiles.files, q) : []
  const pulls = findPullRequests(pullRows, q)
  const settings = findSettings(q, say, settingsHref)
  const places = findPlaces(SEARCH_PLACES, q, say)
  const pending = cursors.query === q ? cursors.next : {}
  const moreMessages = () => {
    if (loadingMore) return
    const asked = q
    setLoadingMore(true)
    void Promise.all(
      Object.entries(pending).map(([computerId, cursor]) => searchPage(computerId, cursor).catch(() => null)),
    )
      .then((pages) => {
        const found = pages.filter((entry) => entry !== null)
        // Hits keep the search they answer, so ones for an earlier search never show under a newer one.
        setHits((shown) => [
          ...shown,
          ...found.flatMap(({ computerId, page }) => page.items.map((hit) => ({ query: asked, computerId, hit }))),
        ])
        setCursors((current) => {
          if (current.query !== asked) return current
          const next = { ...current.next }
          for (const { computerId, page } of found)
            if (page.next) next[computerId] = page.next
            else delete next[computerId]
          return { query: asked, next }
        })
      })
      .finally(() => setLoadingMore(false))
  }
  const messageHits = hits.flatMap(({ query: searchedQuery, computerId, hit }) => {
    if (searchedQuery !== q || !q) return []
    const chat = chatOf(computerId, hit.taskId)
    const task = away[`${computerId}:${hit.taskId}`]
    const thread = chat ?? task
    if (!thread || (!includeArchived && isArchivedThread(thread))) return []
    return [{ chatId: chat?.id ?? scoped(computerId, hit.taskId), title: thread.title, hit }]
  })
  // Matching threads, then the messages that matched, each under its heading, in one list that mounts only the rows
  // near the screen.
  const rows: SearchRow[] = [
    ...(results.length || doneHits.length
      ? [
          {
            kind: 'head' as const,
            key: 'head:threads',
            title: q ? t.chats : t.recent,
            count: q ? results.length + doneHits.length : 0,
          },
          ...results.map((chat) => ({ kind: 'chat' as const, key: `chat:${chat.id}`, chat })),
          ...doneHits.map((row) => ({ kind: 'done' as const, ...row, key: `done:${row.key}` })),
          ...(done.more
            ? [
                {
                  kind: 'more' as const,
                  key: 'more:threads',
                  title: say('Show more threads'),
                  busy: done.loading,
                  onPress: done.loadMore,
                },
              ]
            : []),
        ]
      : []),
    ...(archivedHits.length
      ? [
          { kind: 'head' as const, key: 'head:archived', title: say('Archived'), count: archivedHits.length },
          ...archivedHits.map((row) => ({
            kind: 'archived' as const,
            key: `archived:${row.key}`,
            hostId: row.hostId,
            task: row.task,
          })),
          ...(archived.more
            ? [
                {
                  kind: 'more' as const,
                  key: 'more:archived',
                  title: say('Show more threads'),
                  busy: archived.loading,
                  onPress: archived.loadMore,
                },
              ]
            : []),
        ]
      : []),
    ...(messageHits.length
      ? [
          { kind: 'head' as const, key: 'head:messages', title: t.inMessages, count: messageHits.length },
          ...messageHits.map(({ chatId, title, hit }) => ({
            kind: 'hit' as const,
            key: `hit:${chatId}:${hit.sessionId}:${hit.seq}`,
            chatId,
            title,
            hit,
          })),
        ]
      : []),
    // Also when none of the first ones could be shown, so the next page is never out of reach.
    ...(Object.keys(pending).length
      ? [
          {
            kind: 'more' as const,
            key: 'more:messages',
            title: say('Show more messages'),
            busy: loadingMore,
            onPress: moreMessages,
          },
        ]
      : []),
    ...(files.length && fileChat
      ? [
          {
            kind: 'head' as const,
            key: 'head:files',
            title: say('Files in {0}', { 0: fileChat.title }),
            count: files.length,
          },
          ...files.map((file) => ({
            kind: 'file' as const,
            key: `file:${file.repoId}:${file.path}`,
            chat: fileChat,
            file,
          })),
        ]
      : []),
    ...(pulls.length
      ? [
          { kind: 'head' as const, key: 'head:pulls', title: say('Pull requests'), count: pulls.length },
          ...pulls.map((row) => ({ kind: 'pull' as const, key: `pull:${row.pr.url}`, row })),
        ]
      : []),
    ...(settings.length
      ? [
          { kind: 'head' as const, key: 'head:settings', title: say('Settings'), count: settings.length },
          ...settings.map((entry) => ({ kind: 'setting' as const, ...entry })),
        ]
      : []),
    ...(places.length
      ? [
          { kind: 'head' as const, key: 'head:places', title: say('Actions'), count: 0 },
          ...places.map((place) => ({ kind: 'place' as const, key: `place:${place.key}`, place })),
        ]
      : []),
  ]
  const renderRow = (row: SearchRow) => {
    if (row.kind === 'head') return <Section title={row.title} count={row.count || undefined} />
    if (row.kind === 'chat') return <ChatRow chat={row.chat} />
    if (row.kind === 'more') return <Button kind="ghost" title={row.title} busy={row.busy} onPress={row.onPress} />
    if (row.kind === 'done' || row.kind === 'archived')
      return (
        <FoundRow
          icon={<RowMark chat={row.task} computerId={row.hostId} />}
          mark={row.kind === 'done' ? <Check size={14} color={c.ok} /> : <Archive size={14} color={c.text2} />}
          title={row.task.title}
          detail={[
            label(row.hostId, row.task.projectId),
            row.kind === 'archived'
              ? archivedByText(row.task.archivedBy, say)
              : `${say('Done')} · ${ago(row.task.doneAt ?? row.task.lastActiveAt)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: scoped(row.hostId, row.task.id) } })}
        />
      )
    if (row.kind === 'pull')
      return (
        <FoundRow
          icon={<GitPullRequest size={18} color={c.text2} />}
          title={row.row.pr.title}
          detail={`${row.row.repoName} #${row.row.pr.number}`}
          onPress={() =>
            router.push({
              pathname: '/pull-request',
              params: {
                computer: row.row.host,
                project: row.row.projectId,
                repoId: row.row.repoId,
                url: row.row.pr.url,
              },
            })
          }
        />
      )
    if (row.kind === 'file')
      return (
        <FoundRow
          icon={<FileText size={18} color={c.text2} />}
          title={row.file.name}
          detail={row.file.folder}
          onPress={() =>
            router.push({
              pathname: '/explorer',
              params: {
                computer: row.chat.computerId,
                ctx: row.chat.taskId,
                repoId: row.file.repoId,
                path: row.file.path,
              },
            })
          }
        />
      )
    if (row.kind === 'setting')
      return (
        <FoundRow
          icon={<Settings size={18} color={c.text2} />}
          title={<Marked text={row.title} hits={row.hits} />}
          detail={row.page}
          onPress={() => router.push(row.href)}
        />
      )
    if (row.kind === 'place')
      return (
        <FoundRow
          icon={<ArrowRight size={18} color={c.text2} />}
          title={say(row.place.label)}
          onPress={() => router.push(row.place.pathname)}
        />
      )
    const { chatId, title, hit } = row
    return (
      <View>
        <Row
          onPress={() => router.push({ pathname: '/chat/[id]', params: { id: chatId } })}
          style={{ paddingVertical: 11, minHeight: ROW_HEIGHT.phone }}
        >
          <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
            <T weight="500" numberOfLines={1}>
              {title}
            </T>
            <T size={font.control} tone="text2" numberOfLines={2}>
              {hit.snippet}
            </T>
          </View>
        </Row>
      </View>
    )
  }
  return (
    <Screen>
      <Header large title={t.search} />
      {/* Keep search in the native navigation bar. */}
      {Platform.OS === 'web' ? null : (
        <Stack.SearchBar
          ref={search}
          autoFocus={Platform.OS === 'android'}
          headerIconColor={c.text}
          placeholder={t.search}
          textColor={c.text}
          hintTextColor={c.text2}
          tintColor={c.accent}
          autoCapitalize="none"
          onChangeText={(event) => setQuery(event.nativeEvent.text)}
          onCancelButtonPress={() => setQuery('')}
        />
      )}
      {Platform.OS === 'ios' ? (
        <Stack.Toolbar placement="bottom">
          <Stack.Toolbar.SearchBarSlot />
        </Stack.Toolbar>
      ) : null}
      <PageLegendList
        fullWidth
        data={rows}
        keyExtractor={(row) => row.key}
        renderItem={({ item }) => renderRow(item)}
        getItemType={(row) => row.kind}
        estimatedItemSize={64}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        ListHeaderComponent={
          <>
            {Platform.OS === 'web' ? (
              <ListSearch value={query} onChangeText={setQuery} label={t.search} style={{ marginBottom: space.m }} />
            ) : null}
            <Row style={{ paddingVertical: space.s }}>
              <T tone="text2" style={{ flex: 1 }}>
                {say('Include archived')}
              </T>
              <Toggle
                value={includeArchived}
                onValueChange={setIncludeArchived}
                accessibilityLabel={say('Include archived')}
              />
            </Row>
            {q.length >= 2 ? (
              <>
                <View style={{ height: space.xs }} />
                <OfflineHostsLine
                  {...offline}
                  floating
                  note={say('What was said in its threads can’t be searched until then.')}
                />
              </>
            ) : null}
          </>
        }
        ListEmptyComponent={
          <Nothing icon={Search} title={q ? t.searchEmpty : t.search} detail={q ? '' : t.searchHint} />
        }
      />
    </Screen>
  )
}

/** A file, pull request, setting or place Search found: its mark, name and where it is. */
function FoundRow({
  icon,
  mark,
  title,
  detail,
  onPress,
}: {
  icon: ReactNode
  /** How a thread stands, at the row's end. */
  mark?: ReactNode
  title: ReactNode
  detail?: string
  onPress: () => void
}) {
  return (
    <View>
      <Row onPress={onPress} style={{ paddingVertical: 11, gap: space.m, minHeight: ROW_HEIGHT.phone }}>
        {/* As wide as a thread row's mark, so every title in the list starts at one edge. */}
        <View style={{ width: ROW_MARK, alignItems: 'center' }}>{icon}</View>
        <View style={{ flex: 1, gap: ROW_LINE_GAP }}>
          <T weight="500" numberOfLines={1}>
            {title}
          </T>
          {detail ? (
            <T size={font.control} tone="text2" numberOfLines={1}>
              {detail}
            </T>
          ) : null}
        </View>
        {mark}
      </Row>
    </View>
  )
}
