import type { LegendListRef } from '@legendapp/list/react-native'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Linking, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import {
  Bookmark,
  Copy,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  Layers,
  Monitor,
  MessageSquare,
  SlidersHorizontal,
} from '../icons'
import type { ForgeService, PullRequestPageRequest, RepositoryPullRequests } from '@ramu/shared/types'
import {
  DEFAULT_PULL_REQUEST_LIST_PREFS,
  FORGE_NAMES,
  PULL_REQUEST_FILTER_LABEL,
  PULL_REQUEST_GROUPINGS,
  PULL_REQUEST_GROUPING_LABEL,
  PULL_REQUEST_SORTS,
  PULL_REQUEST_SORT_LABEL,
  isCustomizedPullRequestListPrefs,
  matchesPullRequestRow,
  mergedPullRequestRows,
  parsePullRequestListPrefs,
  pullRequestRef,
  pullRequestRepoKey,
  sortPullRequestRows,
  type MergedPullRequestRow,
  type PullRequestFilter,
  type PullRequestListPrefs,
} from '@ramu/shared/pullRequests'
import { groupPullRequestRows, inPullRequestFilter, type PullRequestRowGroup } from '@ramu/shared/pullRequestCategories'
import { needsAccess } from '@ramu/shared/pullRequestAccess'
import { shortHostName } from '@ramu/shared/hostLabel'
import { copyText } from '../runtime/feedback'
import { font, radius, space, useTheme } from '../theme'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { LegendList } from '@legendapp/list/react-native'
import { cappedPullRequestLists, hasMorePullRequests } from '@ramu/shared/pullRequestPages'
import { usePullRequestPages } from '../runtime/pullRequestPages'
import { LoadMoreRow } from './LoadMoreRow'
import {
  Header,
  HeaderMenu,
  LargeTitle,
  PageLegendList,
  Screen,
  useScrolledUnderBar,
  type HeaderMenuAction,
} from './Screen'
import { Nothing } from './NeedsYouParts'
import { Button, Chip, GroupLabel, Sheet, T, Toggle } from './ui'
import { ListSearch } from './ListSearch'
import { SheetGroup, SheetOption } from './SheetOptions'
import { PullRequestListNotices } from './PullRequestListNotices'
import { OfflineHostsLine, useOfflineEmpty } from './OfflineHosts'
import { useAwayHosts } from '../runtime/awayHosts'
import {
  PHONE_PULL_REQUEST_FILTERS,
  PULL_REQUEST_PREFS_KEY,
  pullRequestRepoLabel as repoLabel,
} from '../runtime/pullRequestList'
import { pullRequestStatusOf } from '@ramu/shared/pullRequestState'
import { StateBadge } from './PullRequestParts'
import { PullRequestListRow, PullRequestRowSkeleton } from './PullRequestListRow'
import { stackPlaces } from '@ramu/shared/pullRequestStacks'
import { pullRequestCopy } from '../runtime/pullRequestCopy'
import { useIdentityView } from '../runtime/identities'
import { translate } from '@ramu/shared/i18n'
import { ListPane } from './ListPane'
import { PullRequestViewsSheet, usePullRequestViews } from './PullRequestViewsSheet'
import {
  activePullRequestView,
  type PullRequestSavedView,
  type PullRequestViewState,
} from '@ramu/shared/pullRequestViews'
import { PullRefresh } from './PullRefresh'
import { StillReading } from './StillReading'
import { useShownWrites } from '../runtime/shownWrites'
import { listsWithWrites } from '@ramu/shared/shownWrites'
import { followPullRequestLists, settledPullRequestLists } from '@ramu/shared/listParts'
import { afterDismissals } from '../runtime/presentation'
import { useHostChanges } from '../runtime/useHostChanges'

/** The repository picker's choice: everything, one hosting service whole, or one repository on every host. */
type Scope = { kind: 'all' } | { kind: 'service'; service: ForgeService } | { kind: 'repo'; key: string }

// Remembered for the session, so the list beside an open pull request shows the tab and scope you left.
let lastFilter: PullRequestFilter = 'open'
let lastScope: Scope = { kind: 'all' }

type PullRequestSection = PullRequestRowGroup<unknown>['kind']

/** A list item: a pull request, or a section heading with its count. */
type ListItem =
  | { kind: 'row'; row: MergedPullRequestRow; section: PullRequestSection; first: boolean }
  | { kind: 'section'; key: string; section: PullRequestSection; label: string; count: number }

/** Where a pull request opens: its host, project and repository there, and its address. */
export type PullRequestTarget = { computer: string; project: string; repoId: string; url: string }

/**
 * Every pull request on every paired host in one list, as the desktop's Pull requests page: the reviews asked of you
 * and your own ones that wait on you first, with the thread working on each. It is the Pull requests tab's page; a row
 * opens one in full. As a pane it sits
 * beside the open pull request on a wide window, marks it, and opens another in its place.
 */
export function PullRequestList({ pane }: { pane?: { openUrl: string; open(target: PullRequestTarget): void } }) {
  const say = useSay()
  const router = useRouter()
  const store = useStore()
  const edge = useScrolledUnderBar<LegendListRef>(40)
  const insets = useSafeAreaInsets()
  const [menuOpen, setMenuOpen] = useState(false)
  // From a thread's Source Control: that host's repository only, until the chip clears it.
  const params = useLocalSearchParams<{ computer?: string; repo?: string }>()
  const [repo, setRepo] = useState<{ computer: string; repoId: string } | null>(
    params.computer && params.repo ? { computer: params.computer, repoId: params.repo } : null,
  )
  const [filter, setFilterState] = useState<PullRequestFilter>(repo ? 'open' : lastFilter)
  const setFilter = (next: PullRequestFilter) => {
    if (!repo) lastFilter = next
    setFilterState(next)
  }
  // The tab stays mounted, so a later link from Source Control arrives as new parameters on this same screen.
  useEffect(() => {
    if (!params.computer || !params.repo) return
    setRepo({ computer: params.computer, repoId: params.repo })
    setFilterState('open')
  }, [params.computer, params.repo])
  const [search, setSearch] = useState('')
  const [prefs, setPrefsState] = useState<PullRequestListPrefs>(() =>
    parsePullRequestListPrefs(store.drafts?.[PULL_REQUEST_PREFS_KEY]),
  )
  const updatePrefs = (patch: Partial<PullRequestListPrefs>) => {
    setPrefsState((current) => {
      const next = { ...current, ...patch }
      store.setDraft?.(PULL_REQUEST_PREFS_KEY, JSON.stringify(next))
      return next
    })
  }
  const [customizing, setCustomizing] = useState(false)
  const [viewing, setViewing] = useState(false)
  const [scope, setScopeState] = useState<Scope>(lastScope)
  const setScope = (next: Scope) => {
    lastScope = next
    setScopeState(next)
  }
  const [picking, setPicking] = useState(false)
  const [pickingFilter, setPickingFilter] = useState(false)
  const [repoQuery, setRepoQuery] = useState('')
  const [menu, setMenu] = useState<MergedPullRequestRow | null>(null)
  // Each host's lists as this phone last read them, so the page opens on them (an offline host's too) and reads again.
  const [lists, setLists] = useState<
    Record<string, { open?: RepositoryPullRequests[]; closed?: RepositoryPullRequests[] }>
  >(() =>
    Object.fromEntries(
      store.computers.flatMap((pc) => {
        const open = pullRequestCopy.read(pc.id, 'forge.allPullRequests', false, false)
        const closed = pullRequestCopy.read(pc.id, 'forge.allPullRequests', true, false)
        return open || closed ? [[pc.id, { open, closed }]] : []
      }),
    ),
  )
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [refreshing, setRefreshing] = useState(false)
  const online = store.computers.filter((pc) => pc.status === 'online')
  const onlineKey = online.map((pc) => pc.id).join(',')
  const closed = filter === 'closed'

  const latestLists = useRef(lists)
  const turns = useRef(new Map<string, number>())
  const load = useCallback(
    async (computerId: string, force: boolean) => {
      const which = closed ? 'closed' : 'open'
      const key = `${computerId} ${which}`
      const turn = (turns.current.get(key) ?? 0) + 1
      turns.current.set(key, turn)
      // A read a newer one replaced shows nothing more.
      const stopped = () => turns.current.get(key) !== turn
      const show = (next: RepositoryPullRequests[]) => {
        if (stopped()) return
        latestLists.current = {
          ...latestLists.current,
          [computerId]: { ...latestLists.current[computerId], [which]: next },
        }
        setLists(latestLists.current)
      }
      try {
        const next = await followPullRequestLists({
          kept: latestLists.current[computerId]?.[which],
          show,
          stopped,
          part: (after) =>
            store.invoke(computerId, 'forge.allPullRequestsPart', closed, force && after === null, after),
          whole: () => store.invoke(computerId, 'forge.allPullRequests', closed, force),
        })
        if (stopped()) return
        pullRequestCopy.keep(computerId, 'forge.allPullRequests', next, closed, false)
        show(next)
        setFailed(({ [computerId]: _gone, ...rest }) => rest)
      } catch (error) {
        if (stopped()) return
        const partial = latestLists.current[computerId]?.[which]
        if (partial) show(settledPullRequestLists(partial))
        // An offline host keeps what it last gave and says why.
        setFailed((all) => ({ ...all, [computerId]: error instanceof Error ? error.message : String(error) }))
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the store's invoke is stable for a host
    [closed],
  )
  // A merge, a check or a comment the host hears of while the list is open shows without a pull to refresh.
  useHostChanges(
    online.map((pc) => pc.id),
    ['forge:changed'],
    (id) => void load(id, false),
  )
  // Coming back from a pull request (merged, closed, replied to) shows where everything stands now.
  useFocusEffect(
    useCallback(() => {
      for (const id of onlineKey.split(',').filter(Boolean)) void load(id, false)
    }, [onlineKey, load]),
  )

  // Load more reads past each repository's first page; the pages read stay through a refresh.
  const readPages = (host: string, requests: PullRequestPageRequest[]) =>
    store.invoke(host, 'forge.pullRequestPage', requests)
  const shown = useShownWrites()
  const openPages = usePullRequestPages(
    Object.fromEntries(
      Object.entries(lists).map(([host, entry]) => [host, entry.open && listsWithWrites(entry.open, shown, host)]),
    ),
    false,
    readPages,
  )
  const closedPages = usePullRequestPages(
    Object.fromEntries(
      Object.entries(lists).map(([host, entry]) => [host, entry.closed && listsWithWrites(entry.closed, shown, host)]),
    ),
    true,
    readPages,
  )
  const pages = closed ? closedPages : openPages
  const hostIds = store.computers.map((pc) => pc.id).join('\n')
  const identities = useIdentityView(useMemo(() => (hostIds ? hostIds.split('\n') : []), [hostIds]))
  const multi = store.computers.length > 1
  const name = (computerId: string) => shortHostName(store.computers.find((pc) => pc.id === computerId)?.name ?? '')
  const inScope = (entry: { service?: ForgeService; projectName: string; repoName: string; repoId: string }) =>
    scope.kind === 'all' ||
    (scope.kind === 'service' ? (entry.service ?? 'github') === scope.service : pullRequestRepoKey(entry) === scope.key)
  // A pull request whose repository several hosts have shows once, opening where its thread is.
  const rowsOf = (which: 'open' | 'closed'): MergedPullRequestRow[] =>
    mergedPullRequestRows(
      Object.keys(lists).map((host) => ({
        host,
        repositories: (which === 'open' ? openPages : closedPages).repositories[host] ?? [],
      })),
      online.map((pc) => pc.id),
    )
      .filter(
        (row) =>
          (!repo || row.sources.some((source) => source.host === repo.computer && source.repoId === repo.repoId)) &&
          inScope(row) &&
          identities.shows(row.host, row.projectId) &&
          matchesPullRequestRow(row, search),
      )
      .map((row) => {
        // From a thread's Source Control, the pull request opens on that thread's host.
        const source = repo && row.sources.find((entry) => entry.host === repo.computer)
        return source ? { ...row, ...source } : row
      })
  const openRows = rowsOf('open')
  const repositories = Object.entries(openPages.repositories).flatMap(([host, entry]) =>
    (entry ?? []).map((item) => ({ ...item, host })),
  )
  // Load more and the lists the host cannot page, for the repositories this list shows.
  const shownRepositories = Object.entries(pages.repositories).flatMap(([host, entry]) =>
    (entry ?? []).filter((item) => (!repo || (host === repo.computer && item.repoId === repo.repoId)) && inScope(item)),
  )
  const listState = closed ? 'closed' : 'open'
  const moreToLoad = hasMorePullRequests(shownRepositories, listState)
  const cappedNotes = cappedPullRequestLists(shownRepositories, listState).map(({ repoName, count }) =>
    say('Showing the first {0} pull requests of {1}', { 0: String(count), 1: repoName }),
  )
  // Each open pull request's place in its stack, found within its own repository's list.
  const stackPlace = new Map(repositories.flatMap((item) => [...stackPlaces(item.pullRequests)]))
  const services = [...new Set(repositories.map((item) => item.service ?? 'github'))]
  // One choice per repository, however many hosts have it.
  const uniqueRepos = [...new Map(repositories.map((item) => [pullRequestRepoKey(item), item])).values()]
  const rows = sortPullRequestRows(
    (closed ? rowsOf('closed') : openRows).filter(
      (row) => inPullRequestFilter(row, filter) && (closed || !prefs.hideDrafts || !row.pr.draft),
    ),
    prefs.sort,
  )
  const repoName = useMemo(() => {
    if (!repo) return null
    const found = (lists[repo.computer]?.open ?? []).find((entry) => entry.repoId === repo.repoId)
    return found ? repoLabel(found) : say('This repository')
  }, [repo, lists, say])
  // Only what waits on the person is counted; the other filters say enough by name.
  const needsYouCount = openRows.filter(
    (row) => inPullRequestFilter(row, 'needs-you') && (!prefs.hideDrafts || !row.pr.draft),
  ).length
  const scopeLabel =
    scope.kind === 'all'
      ? say('All repositories')
      : scope.kind === 'service'
        ? say('All on {0}', { 0: FORGE_NAMES[scope.service] })
        : (() => {
            const found = uniqueRepos.find((item) => pullRequestRepoKey(item) === scope.key)
            return found ? repoLabel(found) : say('All repositories')
          })()
  const attention = repositories.filter(
    (item) =>
      needsAccess(item) && (!repo || (item.host === repo.computer && item.repoId === repo.repoId)) && inScope(item),
  )
  // A host out of reach shows the rows this phone last read of it, and the line above says so; one in reach that failed
  // says why.
  const listed = repo ? store.computers.filter((pc) => pc.id === repo.computer) : store.computers
  const away = useAwayHosts(listed)
  const offline = {
    hosts: listed,
    away,
    saved: (id: string) =>
      lists[id]?.[listState]
        ? { at: pullRequestCopy.savedAt(id, 'forge.allPullRequests', closed, false) ?? null }
        : null,
  }
  const offlineEmpty = useOfflineEmpty(offline, GitPullRequest)
  const failedOnline = Object.fromEntries(Object.entries(failed).filter(([id]) => online.some((pc) => pc.id === id)))
  // Only a page with nothing kept waits on a spinner; kept lists show while every host reads again.
  const reading = [...new Set(shownRepositories.filter((item) => item.reading).map((item) => item.repoName))]
  const waiting =
    (!Object.values(lists).some((entry) => entry[closed ? 'closed' : 'open']) && online.some((pc) => !failed[pc.id])) ||
    (!rows.length && reading.length > 0)
  const anyReachable = repositories.some((item) => item.availability === 'ready' && !item.error)

  // Every pull request opens in full here, as on the desktop; one from a repository in no project is read and acted
  // on through the service, as the account that found it.
  const open = (row: MergedPullRequestRow) => {
    const target = { computer: row.host, project: row.projectId, repoId: row.repoId, url: row.pr.url }
    if (pane) pane.open(target)
    else router.push({ pathname: '/pull-request', params: target })
  }
  const later = (run: () => void) => {
    setMenu(null)
    // iOS presents what comes next only once this sheet has gone.
    afterDismissals(run)
  }
  const pickerQuery = repoQuery.trim().toLowerCase()
  const shownRepos = uniqueRepos.filter((item) => !pickerQuery || repoLabel(item).toLowerCase().includes(pickerQuery))

  // With no host in reach there is nothing to read again; the notices say each host is offline.
  const refreshControl = online.length ? (
    <PullRefresh
      refreshing={refreshing}
      onRefresh={() => {
        setRefreshing(true)
        void Promise.all(online.map((pc) => load(pc.id, true))).finally(() => setRefreshing(false))
      }}
    />
  ) : undefined
  // With no repository on a hosting service anywhere, there is nothing to search or narrow: the page is its empty state.
  const nothingAtAll = !waiting && !anyReachable && !attention.length && !openRows.length && !repo
  const customized = isCustomizedPullRequestListPrefs(prefs)
  const sortLabel = say(PULL_REQUEST_SORT_LABEL[prefs.sort])
  const pickRepos = uniqueRepos.length > 1 && !repo
  const hasFilters = !!search.trim() || scope.kind !== 'all' || !!repo || (!closed && prefs.hideDrafts)
  const clearFilters = () => {
    setSearch('')
    setScope({ kind: 'all' })
    setRepo(null)
    if (prefs.hideDrafts) updatePrefs({ hideDrafts: false })
  }
  // Saved views are the first host's that is online (or the one the list was opened for), as kept on that host.
  const viewsHost = repo?.computer ?? online[0]?.id ?? null
  const { views, setViews } = usePullRequestViews(viewsHost)
  const viewState: PullRequestViewState = {
    filter,
    repo: scope.kind === 'all' ? '' : scope.kind === 'service' ? `service:${scope.service}` : scope.key,
    search,
    sort: prefs.sort,
    grouping: prefs.grouping,
    hideDrafts: prefs.hideDrafts,
  }
  const activeView = activePullRequestView(views, viewState)
  const applyView = (view: PullRequestSavedView) => {
    setFilter(view.filter)
    setScope(
      !view.repo
        ? { kind: 'all' }
        : view.repo.startsWith('service:')
          ? { kind: 'service', service: view.repo.slice('service:'.length) as ForgeService }
          : { kind: 'repo', key: view.repo },
    )
    setSearch(view.search)
    updatePrefs({ sort: view.sort, grouping: view.grouping, hideDrafts: view.hideDrafts })
  }
  // Customization and repository scope sit in the header menu as well as the chip strip.
  const menuActions: HeaderMenuAction[] = [
    ...(viewsHost
      ? [
          {
            label: activeView ? activeView.name : say('Saved views'),
            icon: 'bookmark' as const,
            onPress: () => setViewing(true),
          },
        ]
      : []),
    {
      label: say('Customize'),
      icon: 'slider.horizontal.3',
      onPress: () => setCustomizing(true),
    },
    ...(pickRepos ? [{ label: `${scopeLabel}…`, icon: 'folder' as const, onPress: () => setPicking(true) }] : []),
  ]
  const actions = nothingAtAll ? null : (
    <HeaderMenu label={say('More')} actions={menuActions} onPress={() => setMenuOpen(true)} />
  )
  const notices = (
    <PullRequestListNotices
      repos={attention}
      failed={failedOnline}
      manyHosts={multi}
      onRetry={(host) => load(host, true)}
    />
  )
  // The search, filters and notices scroll above the rows; only the rows near the screen are mounted.
  const header = nothingAtAll ? (
    <>
      {notices}
      <OfflineHostsLine {...offline} />
    </>
  ) : (
    <>
      <ListSearch value={search} onChangeText={setSearch} label={say('Search pull requests')} />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: space.s, paddingHorizontal: space.l, paddingVertical: space.m }}
      >
        {repo ? (
          <Chip
            label={repoName ?? ''}
            selected
            accessibilityHint={say('Shows every repository again')}
            onPress={() => {
              setRepo(null)
              setFilter('open')
            }}
          />
        ) : null}
        <Chip
          label={say(PULL_REQUEST_FILTER_LABEL[filter])}
          count={needsYouCount || undefined}
          countTone={needsYouCount ? 'need' : undefined}
          selected={filter !== 'open'}
          chevron
          accessibilityLabel={say('Filter')}
          onPress={() => setPickingFilter(true)}
        />
        {pickRepos ? (
          <Chip
            label={scopeLabel}
            selected={scope.kind !== 'all'}
            chevron
            accessibilityLabel={say('Repository')}
            onPress={() => setPicking(true)}
          />
        ) : null}
        {identities.choices?.map((identity) => (
          <Chip
            key={identity.id}
            label={translate(store.language, 'Only {name}', { name: identity.name })}
            selected={identities.only === identity.id}
            onPress={() => identities.toggle(identity.id)}
          />
        ))}
        <Chip
          icon={SlidersHorizontal}
          label={say('Customize')}
          selected={customized}
          chevron
          accessibilityLabel={say('Customize list')}
          onPress={() => setCustomizing(true)}
        />
      </ScrollView>
      {/* Why a host or repository is missing from the list, in one block above it. */}
      {notices}
      <OfflineHostsLine {...offline} />
    </>
  )
  const empty = waiting ? (
    <View accessibilityLabel={say('Loading pull requests')} accessibilityRole="progressbar">
      {[0, 1, 2, 3, 4].map((key) => (
        <PullRequestRowSkeleton key={key} />
      ))}
    </View>
  ) : (
    (offlineEmpty ?? (
      <Nothing
        icon={GitPullRequest}
        title={
          !anyReachable && !attention.length
            ? say('No repositories with a hosting service')
            : hasFilters
              ? say('No pull requests match these filters')
              : filter === 'needs-you'
                ? say('No pull requests waiting on you')
                : say('No pull requests here')
        }
        detail={
          !anyReachable && !attention.length
            ? say('Publish a project to GitHub, GitLab, Bitbucket or Azure DevOps to see its pull requests here.')
            : filter === 'needs-you'
              ? say('Reviews asked of you and your pull requests that are ready or blocked show here.')
              : say('Try another tab or repository.')
        }
        action={
          hasFilters ? <Button kind="secondary" title={say('Clear filters')} onPress={clearFilters} /> : undefined
        }
      />
    ))
  )
  // Group rows the same way as desktop: by what it needs (on Open and Needs you), by repository on any tab, or flat.
  const effectiveGrouping =
    prefs.grouping === 'repo' ? 'repo' : filter === 'open' || filter === 'needs-you' ? prefs.grouping : 'none'
  // A computer's name says something only when the rows are not all on the same one.
  const spansHosts = multi && new Set(rows.flatMap((row) => row.sources.map((source) => source.host))).size > 1
  const grouped = groupPullRequestRows(rows, effectiveGrouping, closed)
  const items: ListItem[] = grouped.flatMap((group) =>
    group.kind === 'all'
      ? group.rows.map((row, index) => ({ kind: 'row' as const, row, section: group.kind, first: index === 0 }))
      : [
          {
            kind: 'section' as const,
            key: group.key,
            section: group.kind,
            label: group.kind === 'repo' ? group.label : say(group.label),
            count: group.rows.length,
          },
          ...group.rows.map((row, index) => ({ kind: 'row' as const, row, section: group.kind, first: index === 0 })),
        ],
  )
  const list = {
    data: items,
    keyExtractor: (item: ListItem) =>
      item.kind === 'section' ? `section:${item.key}` : `${item.row.host}:${item.row.pr.url}`,
    getItemType: (item: ListItem) => item.kind,
    renderItem: ({ item, index }: { item: ListItem; index: number }) => {
      if (item.kind === 'section')
        return (
          <GroupLabel need={item.section === 'review' || item.section === 'yours'} count={item.count} first={!index}>
            {item.label}
          </GroupLabel>
        )
      const { row } = item
      return (
        <View>
          <PullRequestListRow
            row={row}
            hostName={spansHosts ? name(row.host) : undefined}
            elsewhere={row.sources.filter((source) => source.host !== row.host).length}
            selected={pane?.openUrl === row.pr.url}
            showAuthor={prefs.showAuthor}
            showDiffSize={prefs.showDiffSize}
            section={item.section}
            stack={stackPlace.get(row.pr.url)}
            offline={away.has(row.host)}
            onOpen={() => open(row)}
            onMenu={() => {
              setMenu(row)
            }}
          />
        </View>
      )
    },
    // The marked row and row display preferences follow changes outside the row objects.
    extraData: `${pane?.openUrl ?? ''}:${prefs.showAuthor ? 1 : 0}:${prefs.showDiffSize ? 1 : 0}`,
    estimatedItemSize: 60,
    keyboardShouldPersistTaps: 'handled' as const,
    ListEmptyComponent: empty,
    ListFooterComponent: (
      <>
        {waiting ? null : (
          <LoadMoreRow
            label={say('Load more pull requests')}
            more={moreToLoad}
            loading={pages.loading}
            error={pages.error}
            notes={cappedNotes}
            onLoadMore={() => void pages.loadMore()}
          />
        )}
        <StillReading names={reading} />
      </>
    ),
    refreshControl,
  }
  const sheets = (
    <>
      {/* The header menu's choices where the bar has no native menu. */}
      <Sheet open={menuOpen} onClose={() => setMenuOpen(false)} title={say('Pull requests')}>
        <SheetGroup>
          {viewsHost ? (
            <SheetOption
              icon={Bookmark}
              title={say('Saved views')}
              help={activeView?.name}
              onPress={() => {
                setMenuOpen(false)
                setTimeout(() => setViewing(true), 300)
              }}
            />
          ) : null}
          <SheetOption
            icon={SlidersHorizontal}
            title={say('Customize')}
            help={`${sortLabel} · ${say(PULL_REQUEST_GROUPING_LABEL[prefs.grouping])}`}
            onPress={() => {
              setMenuOpen(false)
              setTimeout(() => setCustomizing(true), 300)
            }}
          />
          {pickRepos ? (
            <SheetOption
              icon={Layers}
              title={say('Search repositories')}
              help={scopeLabel}
              onPress={() => {
                setMenuOpen(false)
                setTimeout(() => setPicking(true), 300)
              }}
            />
          ) : null}
        </SheetGroup>
      </Sheet>
      {viewsHost ? (
        <PullRequestViewsSheet
          computerId={viewsHost}
          open={viewing}
          onClose={() => setViewing(false)}
          views={views}
          onViews={setViews}
          current={viewState}
          onApply={applyView}
        />
      ) : null}
      <Sheet open={customizing} onClose={() => setCustomizing(false)} title={say('Customize')}>
        <SheetGroup title={say('Sort')}>
          {PULL_REQUEST_SORTS.map((value) => (
            <SheetOption
              key={value}
              title={say(PULL_REQUEST_SORT_LABEL[value])}
              selected={prefs.sort === value}
              onPress={() => updatePrefs({ sort: value })}
            />
          ))}
        </SheetGroup>
        <SheetGroup title={say('Group by')}>
          {PULL_REQUEST_GROUPINGS.map((value) => (
            <SheetOption
              key={value}
              title={say(PULL_REQUEST_GROUPING_LABEL[value])}
              selected={prefs.grouping === value}
              onPress={() => updatePrefs({ grouping: value })}
            />
          ))}
        </SheetGroup>
        <SheetGroup title={say('Show on rows')}>
          {!closed ? (
            <SheetOption
              title={say('Hide drafts')}
              trailing={
                <Toggle
                  value={prefs.hideDrafts}
                  onValueChange={(hideDrafts) => updatePrefs({ hideDrafts })}
                  accessibilityLabel={say('Hide drafts')}
                />
              }
            />
          ) : null}
          <SheetOption
            title={say('Author')}
            trailing={
              <Toggle
                value={prefs.showAuthor}
                onValueChange={(showAuthor) => updatePrefs({ showAuthor })}
                accessibilityLabel={say('Author')}
              />
            }
          />
          <SheetOption
            title={say('Diff size')}
            trailing={
              <Toggle
                value={prefs.showDiffSize}
                onValueChange={(showDiffSize) => updatePrefs({ showDiffSize })}
                accessibilityLabel={say('Diff size')}
              />
            }
          />
        </SheetGroup>
        {customized ? (
          <View style={{ paddingHorizontal: space.l, paddingTop: space.m, paddingBottom: space.l }}>
            <Button kind="ghost" title={say('Reset')} onPress={() => updatePrefs(DEFAULT_PULL_REQUEST_LIST_PREFS)} />
          </View>
        ) : null}
      </Sheet>
      <Sheet open={pickingFilter} onClose={() => setPickingFilter(false)} title={say('Filter')}>
        <SheetGroup>
          {PHONE_PULL_REQUEST_FILTERS.map((entry) => (
            <SheetOption
              key={entry}
              title={say(PULL_REQUEST_FILTER_LABEL[entry])}
              selected={filter === entry}
              trailing={
                entry === 'needs-you' && needsYouCount ? (
                  <T size={font.control} tone="need" weight="600">
                    {needsYouCount}
                  </T>
                ) : undefined
              }
              onPress={() => {
                setPickingFilter(false)
                setFilter(entry)
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
      <Sheet
        open={picking}
        onClose={() => {
          setPicking(false)
          setRepoQuery('')
        }}
        title={say('Search repositories')}
        search={{ value: repoQuery, onChangeText: setRepoQuery, placeholder: say('Search repositories') }}
      >
        {!pickerQuery ? (
          <SheetGroup>
            <SheetOption
              icon={Layers}
              title={say('All repositories')}
              selected={scope.kind === 'all'}
              onPress={() => {
                setScope({ kind: 'all' })
                setPicking(false)
              }}
            />
            {/* With more than one service, each can be chosen whole. */}
            {services.length > 1
              ? services.map((entry) => (
                  <SheetOption
                    key={entry}
                    icon={Layers}
                    title={say('All on {0}', { 0: FORGE_NAMES[entry] })}
                    selected={scope.kind === 'service' && scope.service === entry}
                    onPress={() => {
                      setScope({ kind: 'service', service: entry })
                      setPicking(false)
                    }}
                  />
                ))
              : null}
          </SheetGroup>
        ) : null}
        <SheetGroup>
          {shownRepos.map((item) => (
            <SheetOption
              key={pullRequestRepoKey(item)}
              icon={FolderGit2}
              title={repoLabel(item)}
              help={services.length > 1 ? FORGE_NAMES[item.service ?? 'github'] : undefined}
              selected={scope.kind === 'repo' && scope.key === pullRequestRepoKey(item)}
              onPress={() => {
                setScope({ kind: 'repo', key: pullRequestRepoKey(item) })
                setPicking(false)
                setRepoQuery('')
              }}
            />
          ))}
        </SheetGroup>
      </Sheet>
      <Sheet open={!!menu} onClose={() => setMenu(null)} title={menu?.pr.title}>
        {menu ? (
          <>
            <PullRequestFacts row={menu} hostName={multi ? name(menu.host) : undefined} />
            <SheetGroup>
              {menu.threads.length ? (
                <SheetOption
                  icon={MessageSquare}
                  title={say('Open thread')}
                  help={menu.threads.at(-1)!.title}
                  onPress={() =>
                    later(() =>
                      router.push({
                        pathname: '/chat/[id]',
                        params: { id: store.resolveChat(menu.host, menu.threads.at(-1)!.taskId) },
                      }),
                    )
                  }
                />
              ) : null}
              <SheetOption
                icon={ExternalLink}
                title={say('Open on {0}', { 0: FORGE_NAMES[menu.service] })}
                onPress={() => later(() => void Linking.openURL(menu.pr.url).catch(() => {}))}
              />
              <SheetOption
                icon={Copy}
                title={say('Copy link')}
                onPress={() => {
                  void copyText(menu.pr.url)
                  setMenu(null)
                }}
              />
            </SheetGroup>
            <Button
              title={say('Open pull request')}
              size="lg"
              onPress={() => later(() => open(menu))}
              style={{ marginHorizontal: space.l, marginTop: space.m }}
            />
          </>
        ) : null}
      </Sheet>
    </>
  )

  if (pane)
    return (
      <ListPane title={say('Pull requests')}>
        <LegendList
          {...list}
          contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + space.l }}
          ListHeaderComponent={header}
        />
        {sheets}
      </ListPane>
    )
  return (
    <Screen>
      <Header back={false} large scrollEdge collapsed={edge.scrolled} title={say('Pull requests')} right={actions} />
      <PageLegendList
        ref={edge.ref}
        {...list}
        fullWidth
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: space.xl * 2 }}
        onScroll={edge.onScroll}
        scrollEventThrottle={16}
        ListHeaderComponent={
          <>
            <LargeTitle>{say('Pull requests')}</LargeTitle>
            {header}
          </>
        }
      />
      {sheets}
    </Screen>
  )
}

/**
 * Everything the 60pt row leaves out, at the top of its detail sheet: where it is and who opened it, then its status,
 * open review threads, size and labels.
 */
function PullRequestFacts({ row, hostName }: { row: MergedPullRequestRow; hostName?: string }) {
  const say = useSay()
  const { c } = useTheme()
  const { pr } = row
  const elsewhere = row.sources.filter((source) => source.host !== row.host).length
  const fact = { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 9 } as const
  return (
    <View style={{ paddingHorizontal: space.l, gap: space.m }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 }}>
        <T size={font.rowSecondary} tone="text2">
          {[`${repoLabel(row)} ${pullRequestRef(row.service, pr.number)}`, pr.author, FORGE_NAMES[row.service]]
            .filter(Boolean)
            .join(' · ')}
        </T>
        {hostName ? (
          <>
            <T size={font.rowSecondary} tone="text2">
              {' · '}
            </T>
            <Monitor size={13} color={c.text2} />
            <T size={font.rowSecondary} tone="text2">
              {`${hostName}${elsewhere ? ` +${elsewhere}` : ''}`}
            </T>
          </>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <StateBadge state={pullRequestStatusOf(row).badge} />
        <View
          accessible
          accessibilityLabel={say('Open review threads')}
          style={[fact, { borderRadius: radius.row, backgroundColor: c.hover }]}
        >
          <MessageSquare size={13} color={c.text2} />
          <T size={font.control} tone="text2">
            {String(pr.openThreads ?? 0)}
          </T>
        </View>
        {pr.additions !== undefined && pr.deletions !== undefined ? (
          <View
            accessible
            accessibilityLabel={say('{0} lines added, {1} removed', { 0: pr.additions, 1: pr.deletions })}
            style={[fact, { borderRadius: radius.row, backgroundColor: c.hover }]}
          >
            <T size={font.control} tone="ok">{`+${pr.additions}`}</T>
            <T size={font.control} tone="bad">{`−${pr.deletions}`}</T>
          </View>
        ) : null}
        {pr.labels?.map((label) => (
          <View key={label} style={[fact, { borderRadius: radius.row, backgroundColor: c.hover, maxWidth: 160 }]}>
            <T size={font.control} tone="text2" numberOfLines={1}>
              {label}
            </T>
          </View>
        ))}
      </View>
    </View>
  )
}
