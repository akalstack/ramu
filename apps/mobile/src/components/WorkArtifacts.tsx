import type { LegendListRef } from '@legendapp/list/react-native'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { AppWindow, Pin, PinOff, Search, Trash2, Upload } from '../icons'
import { ARTIFACT_KINDS, type ArtifactInfo, type ArtifactKind } from '@ramu/shared/artifacts'
import { shortHostName } from '@ramu/shared/hostLabel'
import { appendPage, mergedPages, PAGE_LIMIT_MAX } from '@ramu/shared/paging'
import { font, space, useTheme } from '../theme'
import { useStore } from '../runtime/store'
import { ago, useSay } from '../i18n'
import { Header, HeaderButton, LargeTitle, PageLegendList, Screen, useScrolledUnderBar } from './Screen'
import { ArtifactMenu } from './ArtifactActions'
import { useArtifactCommands } from './artifactCommands'
import { ArtifactImportSheet } from './ArtifactImportSheet'
import { SwipeRow } from './SwipeRow'
import { SheetSlot } from './SheetSlot'
import { Nothing } from './NeedsYouParts'
import { HostChip } from './HostChip'
import { Chip, Row, Sheet, T, tap } from './ui'
import { ListSearch } from './ListSearch'
import { OfflineHostsLine, OfflineMark, useOfflineEmpty } from './OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import { SheetGroup, SheetOption } from './SheetOptions'
import { ArtifactKindMark, kindIcon, kindLabel } from './ArtifactKindMark'
import { useRightSwipe } from '../runtime/useRightSwipe'
import { ROW_HEIGHT, ROW_LINE_GAP } from '@ramu/shared/tokens'
import { PullRefresh } from './PullRefresh'

/** The column an artifact's emoji sits in, and where the row's text and divider start after it. */
const ARTIFACT_ICON = 28
/** Artifacts each host sends at a time. */
const ARTIFACT_PAGE = 50

/** What one host has sent for the current search and kind. */
interface HostArtifacts {
  items: ArtifactInfo[]
  next: string | null
  kinds: ArtifactKind[]
  /** When this list was read. */
  at: number
}

/** The list's order, as the host keeps it: pinned first, then the newest change. */
const byListOrder = (a: ArtifactInfo, b: ArtifactInfo) =>
  Number(b.pinned) - Number(a.pinned) || b.changedAt - a.changedAt || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0)

/** More → Artifacts: every artifact on the paired hosts, newest first with pinned ones on top, as on the desktop. */
export function WorkArtifacts() {
  const { c } = useTheme()
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  // Stable across store changes, so loads and subscriptions run once rather than on every streamed update.
  const { invoke, subscribe } = store
  const scrolledEdge = useScrolledUnderBar<LegendListRef>(40)
  const multi = store.computers.length > 1
  const [allHosts, setAllHosts] = useState(true)
  const hosts = useMemo(
    () => (multi && allHosts ? store.computers : store.computers.filter((x) => x.id === store.selected)),
    [multi, allHosts, store.computers, store.selected],
  )
  const [pages, setPages] = useState<Record<string, HostArtifacts>>({})
  const [query, setQuery] = useState('')
  // The kind filter appears once the host holds more than one kind to tell apart.
  // Pinned narrows the list as a kind does, so the two are one choice.
  const [kind, setKind] = useState<ArtifactKind | 'all' | 'pinned'>('all')
  const [choosingKind, setChoosingKind] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [importing, setImporting] = useState(false)
  // The row whose menu is open, kept by id so the sheet follows the artifact as it changes.
  const [menu, setMenu] = useState<{ host: string; page: ArtifactInfo; open: boolean } | null>(null)
  const forget = (host: string, id: string) =>
    setPages((all) =>
      all[host] ? { ...all, [host]: { ...all[host], items: all[host].items.filter((x) => x.id !== id) } } : all,
    )
  // The search goes to each host as typing pauses, so one word is one request.
  const [searched, setSearched] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSearched(query.trim()), 250)
    return () => clearTimeout(timer)
  }, [query])
  const filter = useMemo(
    () => ({
      ...(searched ? { query: searched } : {}),
      ...(kind === 'all' ? {} : kind === 'pinned' ? { pinned: true } : { kind }),
    }),
    [searched, kind],
  )
  const filterKey = JSON.stringify(filter)
  const latestFilter = useRef(filterKey)
  latestFilter.current = filterKey
  const loading = useRef(new Set<string>())
  /** A host's first page for the current search and kind, or (`more`) the page after what it has shown. */
  const load = useCallback(
    async (computerId: string, more = false) => {
      const asked = filterKey
      const shown = pagesRef.current[computerId]
      const cursor = more ? shown?.next : null
      if (more && (!cursor || loading.current.has(computerId))) return
      loading.current.add(computerId)
      try {
        // A list read again after a change keeps as many rows as it showed.
        const size = more ? ARTIFACT_PAGE : Math.min(PAGE_LIMIT_MAX, Math.max(ARTIFACT_PAGE, shown?.items.length ?? 0))
        const page = await invoke(computerId, 'artifacts.page', filter, cursor ?? null, size).catch(
          async (error: unknown) => {
            // A host too old to page gives its whole list, filtered here.
            if (cursor) throw error
            const all = await invoke(computerId, 'artifacts.list')
            return { items: all, next: null, kinds: [...new Set(all.map((entry) => entry.kind))] }
          },
        )
        if (asked !== latestFilter.current) return
        setPages((all) => ({
          ...all,
          [computerId]: {
            items: more ? appendPage(all[computerId]?.items ?? [], page.items, (entry) => entry.id) : page.items,
            next: page.next,
            kinds: page.kinds,
            at: Date.now(),
          },
        }))
      } catch {
        // An offline host keeps the list it last gave.
      } finally {
        loading.current.delete(computerId)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `filter` is keyed by filterKey
    [invoke, filterKey],
  )
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const away = useAwayHosts(hosts)
  const offline = {
    hosts,
    away,
    saved: (id: string) => (pages[id] ? { at: pages[id].at } : null),
  }
  const offlineEmpty = useOfflineEmpty(offline, AppWindow)
  const online = hosts.filter((host) => host.status === 'online').map((host) => host.id)
  const onlineKey = online.join(',')
  useEffect(() => {
    for (const id of onlineKey.split(',').filter(Boolean)) void load(id)
    const offs = onlineKey
      .split(',')
      .filter(Boolean)
      .map((id) =>
        subscribe(id, (...[channel, payload]) => {
          if (
            channel === 'background:connection' ||
            (channel === 'artifacts:changed' && !(payload as { run?: unknown }).run)
          )
            void load(id)
        }),
      )
    return () => offs.forEach((off) => off())
  }, [onlineKey, load, subscribe])
  const kinds = ARTIFACT_KINDS.filter(
    (entry) => entry === 'page' && hosts.some((host) => pages[host.id]?.kinds.includes(entry)),
  )
  const needle = query.trim().toLowerCase()
  const rows = mergedPages(
    hosts.map((host) => ({
      items: (pages[host.id]?.items ?? []).map((page) => ({ page, host })),
      // One that is away cannot hold back the others.
      next: host.status === 'online' ? (pages[host.id]?.next ?? null) : null,
    })),
    (a, b) => byListOrder(a.page, b.page),
  ).filter(
    ({ page }) =>
      (kind === 'all' || (kind === 'pinned' ? page.pinned : page.kind === kind)) &&
      page.title.toLowerCase().includes(needle),
  )
  // The list holds pinned ones first, so a host's first row says whether any is pinned.
  const anyPinned = kind === 'pinned' || hosts.some((host) => pages[host.id]?.items[0]?.pinned)
  const more = hosts.some((host) => pages[host.id]?.next)
  const loadMore = () => {
    for (const host of hosts) if (pages[host.id]?.next && host.status === 'online') void load(host.id, true)
  }
  const open = (computer: string, id: string) =>
    router.push({ pathname: '/artifact/[computer]/[id]', params: { computer, id } })
  // Import goes to the host on screen, which has to be able to take it.
  const target = store.computers.find((host) => host.id === store.selected)
  const canImport = target?.status === 'online' && target.access !== 'viewer'
  const shown = menu ? (pages[menu.host]?.items.find((x) => x.id === menu.page.id) ?? menu.page) : null
  return (
    <Screen>
      {/* Artifacts come from threads, so the page has no New; its search is the field above the list. */}
      <Header
        large
        scrollEdge
        collapsed={scrolledEdge.scrolled}
        title={say('Artifacts')}
        right={
          <HeaderButton
            icon={Upload}
            systemIcon="square.and.arrow.down"
            label={say('Import an artifact…')}
            disabled={!canImport}
            onPress={() => setImporting(true)}
          />
        }
      />
      <PageLegendList
        ref={scrolledEdge.ref}
        fullWidth
        data={rows}
        keyExtractor={({ page, host }) => `${host.id}:${page.id}`}
        renderItem={({ item: { page, host } }) => (
          <ArtifactRow
            computerId={host.id}
            page={page}
            onOpen={() => open(host.id, page.id)}
            onMenu={() => setMenu({ host: host.id, page, open: true })}
            onDeleted={() => forget(host.id, page.id)}
          >
            <View style={{ width: ARTIFACT_ICON, alignItems: 'center' }}>
              <T size={font.title}>{page.icon}</T>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: ROW_LINE_GAP }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
                <T weight="500" tone={away.has(host.id) ? 'text2' : 'text'} numberOfLines={1} style={{ flex: 1 }}>
                  {page.title}
                </T>
                {page.pinned ? <Pin size={11} color={c.text2} /> : null}
                <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                  {ago(page.changedAt)}
                </T>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <ArtifactKindMark kind={page.kind} size={12} color={c.text2} />
                <T size={font.control} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {[say(kindLabel(page.kind)), multi ? shortHostName(host.name) : null].filter(Boolean).join(' · ')}
                </T>
                {away.has(host.id) ? <OfflineMark /> : null}
                {page.lastError ? (
                  <T size={font.control} tone="bad" numberOfLines={1}>
                    {`· ${say('Has an error')}`}
                  </T>
                ) : null}
              </View>
            </View>
          </ArtifactRow>
        )}
        estimatedItemSize={60}
        // The host names on each row follow how many hosts are paired, and its mark which are offline, which no row's
        // data carries.
        extraData={`${multi} ${[...away].join(' ')}`}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={scrolledEdge.onScroll}
        scrollEventThrottle={16}
        // About a screen before the end, the next page is already on its way.
        onEndReached={more ? loadMore : undefined}
        onEndReachedThreshold={1}
        refreshControl={
          <PullRefresh
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true)
              void Promise.all(online.map((id) => load(id))).finally(() => setRefreshing(false))
            }}
          />
        }
        ListHeaderComponent={
          <>
            <LargeTitle>{say('Artifacts')}</LargeTitle>
            {/* Search first, then what narrows the list, in the order Pull requests keeps them: the host chip once
                there is a host to choose, the kind once there is more than one kind (or a pinned one). */}
            <ListSearch value={query} onChangeText={setQuery} label={say('Search artifacts')} />
            {multi || kinds.length > 1 || anyPinned ? (
              <View style={{ flexDirection: 'row', gap: space.s, paddingHorizontal: space.l, paddingTop: space.s }}>
                {multi ? <HostChip all={allHosts} onAll={setAllHosts} /> : null}
                {kinds.length > 1 || anyPinned ? (
                  <Chip
                    label={kind === 'all' ? say('All kinds') : kind === 'pinned' ? say('Pinned') : say(kindLabel(kind))}
                    accessibilityLabel={say('Kind')}
                    chevron
                    onPress={() => setChoosingKind(true)}
                  />
                ) : null}
              </View>
            ) : null}
            <View style={{ height: space.m }} />
            <OfflineHostsLine {...offline} />
          </>
        }
        ListEmptyComponent={
          offlineEmpty ? (
            offlineEmpty
          ) : hosts.some((host) => pages[host.id]?.items.length) || filterKey !== '{}' ? (
            // Kept artifacts that the search or kind leaves out are not "none yet".
            <Nothing icon={Search} title={say('No matches')} detail={say('Try other words, or another kind.')} />
          ) : (
            <Nothing
              icon={AppWindow}
              title={say('No artifacts yet')}
              detail={say(
                'Ask an agent for something to keep, like “a tracker for …”, or choose Keep as artifact on a page shown in a thread.',
              )}
            />
          )
        }
      />
      <Sheet open={choosingKind} onClose={() => setChoosingKind(false)} title={say('Kind')}>
        <SheetGroup>
          {(['all', ...(anyPinned ? (['pinned'] as const) : []), ...(kinds.length > 1 ? kinds : [])] as const).map(
            (entry) => (
              <SheetOption
                key={entry}
                icon={entry === 'all' ? undefined : entry === 'pinned' ? Pin : kindIcon(entry)}
                title={entry === 'all' ? say('All kinds') : entry === 'pinned' ? say('Pinned') : say(kindLabel(entry))}
                selected={kind === entry}
                onPress={() => {
                  setKind(entry)
                  setChoosingKind(false)
                }}
              />
            ),
          )}
        </SheetGroup>
      </Sheet>
      <SheetSlot>
        {menu && shown ? (
          <ArtifactMenu
            key={`${menu.host}:${shown.id}`}
            computerId={menu.host}
            page={shown}
            title={shown.title}
            open={menu.open}
            onClose={() => setMenu((current) => current && { ...current, open: false })}
            surface="list"
            on={{ open: () => open(menu.host, shown.id) }}
            onChanged={() => void load(menu.host)}
            onDeleted={() => {
              forget(menu.host, shown.id)
              setMenu(null)
            }}
          />
        ) : null}
      </SheetSlot>
      <SheetSlot>
        {importing && target ? (
          <ArtifactImportSheet
            computerId={target.id}
            onClose={() => setImporting(false)}
            onImported={(id) => open(target.id, id)}
          />
        ) : null}
      </SheetSlot>
    </Screen>
  )
}

/** A list row that opens on tap, offers its menu on a long press, and swipes left to Delete and right to Pin. */
export function ArtifactRow({
  computerId,
  page,
  onOpen,
  onMenu,
  onDeleted,
  children,
}: {
  computerId: string
  page: ArtifactInfo
  onOpen: () => void
  onMenu: () => void
  onDeleted: () => void
  children: ReactNode
}) {
  const { c } = useTheme()
  const say = useSay()
  const commands = useArtifactCommands(computerId)
  const viewOnly = useStore().computers.find((host) => host.id === computerId)?.access === 'viewer'
  const pinLabel = say(page.pinned ? 'Unpin' : 'Pin to top')
  const deleteLabel = say('Delete artifact…')
  const remove = () => void commands.remove(page, onDeleted)
  const pin = () => void commands.togglePin(page)
  // Where a swipe to the right goes back, Pin stays beside Delete.
  const pinLeft = useRightSwipe() === 'back'
  const pinAction = {
    icon: page.pinned ? PinOff : Pin,
    label: pinLeft ? pinLabel : say(page.pinned ? 'Unpin' : 'Pin'),
    color: c.primary,
    onPress: pin,
  }
  return (
    <SwipeRow
      background={c.window}
      actions={
        viewOnly
          ? []
          : [{ icon: Trash2, label: deleteLabel, color: c.bad, onPress: remove }, ...(pinLeft ? [pinAction] : [])]
      }
      leading={viewOnly ? undefined : pinAction}
    >
      <Row
        accessibilityLabel={page.title}
        onPress={onOpen}
        onLongPress={() => {
          tap()
          onMenu()
        }}
        accessibilityActions={[
          { name: 'menu', label: say('Artifact actions') },
          ...(viewOnly
            ? []
            : [
                { name: 'pin', label: pinLabel },
                { name: 'delete', label: deleteLabel },
              ]),
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'menu') onMenu()
          if (event.nativeEvent.actionName === 'pin') pin()
          if (event.nativeEvent.actionName === 'delete') remove()
        }}
        style={{ minHeight: ROW_HEIGHT.phone }}
      >
        {children}
      </Row>
    </SwipeRow>
  )
}
