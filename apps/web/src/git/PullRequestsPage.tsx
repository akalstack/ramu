import { FILTER_CHOSEN, RefreshButton, ToolbarButton } from '@/components/page-header'
import { HostPicker, hostPlaceName } from '@/components/host-picker'
import type { ComputerStatus } from '@ramu/shared/types'
import { forgeBrand } from '@ramu/shared/brands'
import { BrandIcon } from '@/components/brand-icon'
import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keptPullRequestRead, keptReadAt } from './keptPullRequests'
import { usePullRequestPages } from './pullRequestPages'
import { LoadMoreRow } from '@/components/load-more-row'
import { cappedPullRequestLists, hasMorePullRequests } from '@ramu/shared/pullRequestPages'
import { PullRequestViewsMenu } from './PullRequestViews'
import { useQueries, type QueryKey } from '@tanstack/react-query'
import { stackPlaces } from '@ramu/shared/pullRequestStacks'
import {
  Check,
  Eye,
  GitPullRequest,
  Inbox,
  Layers,
  MessageSquare,
  RepositoryGlyph,
  SlidersHorizontal,
  ThreadGlyph,
  User,
  Users,
  type LucideIcon,
} from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ListDetail } from '@/components/list-detail'
import { ListTools } from '@/components/list-tools'
import { BESIDE_PULL_REQUEST } from '../workspace/paneSizes'
import { Row } from '@/components/list-row'
import { PAGE_EMPTY_CLASS, PageTabs } from '@/components/page-tabs'
import { PageHeader } from '@/components/page-header'
import { LoadingLine } from '@/components/loading-line'
import { StillReading } from '@/components/still-reading'
import { useLoadState } from '../lib/useLoadState'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ForgeService, PullRequestGroup, PullRequestSummary, RepositoryPullRequests } from '@ramu/shared/types'
import {
  DEFAULT_PULL_REQUEST_LIST_PREFS,
  FORGE_NAMES,
  PULL_REQUEST_FILTERS,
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
  pullRequestRepoDisplay,
  pullRequestRepoKey,
  pullRequestRowTime,
  pullRequestWaitingDetail,
  sortPullRequestRows,
  type MergedPullRequestRow,
  type PullRequestFilter,
  type PullRequestGrouping,
  type PullRequestListPrefs,
  type PullRequestSort,
  repositoryService,
} from '@ramu/shared/pullRequests'
import { groupPullRequestRows, inPullRequestFilter } from '@ramu/shared/pullRequestCategories'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { ipcQueryKeyOn } from '../dataQueries'
import { copyText, ramu } from '../ipc'
import { HostContent } from '../workspace/HostContent'
import { useHostSelection } from '../workspace/HostSelection'
import { useScopedHosts } from '../workspace/computers'
import { projectCtx, type useWorkspace } from '../workspace/workspace'
import { ownHostId } from '../hosts'
import { DeviceIcon } from '@/components/device-icon'
import { RepositoryAccessNotices } from './RepositoryAccessNotices'
import { OfflineHostsLine, useOfflineEmpty } from '@/components/offline-hosts'
import { awayHosts } from '@ramu/shared/offlineHosts'
import { needsAccess } from '@ramu/shared/pullRequestAccess'
import { readPullRequestLists } from './arrivingLists'
import { useShownWrites } from './shownWrites'
import { listsWithWrites } from '@ramu/shared/shownWrites'
import { errorText } from '../lib/errors'
import { pullRequestStatusOf } from '@ramu/shared/pullRequestState'
import { CommentAvatar } from './CommentAvatar'
import { PullRequestIcon, PullRequestName, StateWord } from './PullRequestIcon'
import { PULL_REQUEST_REFRESH, PullRequestView } from './PullRequestView'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { chosenIdentity, identityChoices, threadIdentity } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'
import { setFoldChoice, useFoldChoices } from '../lib/folds'
import { closeOverlays } from '../workspace/navigateEvent'

const ALL = ''
const SERVICE = 'service:'
const SORT_KEY = 'ramu.pull-requests-sort'
const PREFS_KEY = 'ramu.pull-requests-prefs'
const GROUP_ICONS: Record<PullRequestGroup | 'needs-you', LucideIcon> = {
  'needs-you': Inbox,
  mine: User,
  review: Eye,
  other: Users,
}

/** The list customization last chosen on this device, migrating the earlier sort-only key when present. */
function savedPrefs(): PullRequestListPrefs {
  try {
    const legacy = localStorage.getItem(SORT_KEY)
    const fallbackSort: PullRequestSort =
      legacy === 'readiness' ? 'readiness' : legacy === 'oldest' ? 'oldest' : 'updated'
    return parsePullRequestListPrefs(localStorage.getItem(PREFS_KEY), { sort: fallbackSort })
  } catch {
    return DEFAULT_PULL_REQUEST_LIST_PREFS
  }
}
const FILTER_EVENT = 'ramu:pull-requests-filter'
/** One host's repository, as a thread's Source Control names it. */
type RepoTarget = { host: string; repoId: string }
/** A repository asked for before the page mounted, such as from a thread's Source Control. */
let pendingRepo: RepoTarget | null = null

const SELECT_EVENT = 'ramu:pull-requests-select'
/** A pull request asked for by its address before the page mounted, such as from a link in a thread. */
/** A pull request to open, and whether its reviewers are asked for straight away. */
type WantedPull = { url: string; closed: boolean; askReviewers?: boolean }
let pendingPull: WantedPull | null = null

/** Opens the Pull requests page on one pull request the page lists, found by its address. */
export function showPullRequest(
  ws: ReturnType<typeof useWorkspace>,
  url: string,
  closed: boolean,
  askReviewers = false,
) {
  closeOverlays()
  pendingPull = { url, closed, askReviewers }
  window.dispatchEvent(new CustomEvent(SELECT_EVENT, { detail: pendingPull }))
  ws.setSidebar('pulls')
}

/** Opens the Pull requests page, narrowed to one repository when given. */
export function showPullRequests(ws: ReturnType<typeof useWorkspace>, repo: RepoTarget | null = null) {
  closeOverlays()
  pendingRepo = repo
  window.dispatchEvent(new CustomEvent(FILTER_EVENT, { detail: repo }))
  ws.setSidebar('pulls')
}

const OVERVIEW_EVERY = 300_000

/** Every repository's pull requests on each listed host, refreshed while the window has focus. */
function useHostsPullRequests(includeClosed: boolean, enabled = true) {
  const hosts = useScopedHosts()
  // Hosts whose next read skips the host's cache: Refresh asks once, rather than forcing a read and then refetching.
  const forced = useRef(new Set<string>())
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'forge.allPullRequests', includeClosed),
      queryFn: (query: { queryKey: QueryKey; signal: AbortSignal }) =>
        readPullRequestLists(host.id, query, includeClosed, forced.current.delete(host.id)),
      ...keptPullRequestRead(host.id, 'forge.allPullRequests', includeClosed),
      // An offline host is named on the page instead; it lists again once it is back.
      enabled: enabled && host.status === 'connected',
      refetchInterval: () => (document.hasFocus() ? OVERVIEW_EVERY : false),
    })),
  })
  // The timer rests while the window is in the background, so coming back to a list older than that reads it then.
  const latest = useRef(results)
  latest.current = results
  useEffect(() => {
    if (!enabled) return
    const back = () => {
      for (const query of latest.current)
        if (query.isSuccess && Date.now() - query.dataUpdatedAt > OVERVIEW_EVERY)
          void query.refetch({ cancelRefetch: false })
    }
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [enabled])
  const shown = useShownWrites()
  return hosts.map((host, index) => ({
    host,
    query: results[index]!,
    /** The host's lists with what was just done here on them. */
    data: results[index]!.data && listsWithWrites(results[index]!.data, shown, host.id),
    refresh: () => {
      forced.current.add(host.id)
      return results[index]!.refetch()
    },
  }))
}

/**
 * The open pull requests on the listed hosts the window reaches, one row each, from the same reads the Pull requests
 * page makes, for the rail's count: it adds no reads of its own, and counts nothing from a host's last known list while
 * that host is offline, as Needs you's count does not.
 */
export function useOpenPullRequestRows(): MergedPullRequestRow[] {
  const all = useHostsPullRequests(false)
  const { repositories } = usePullRequestPages(all, false)
  return mergedPullRequestRows(
    all.flatMap(({ host }, index) =>
      host.status === 'connected' || host.status === 'connecting'
        ? [{ host: host.id, repositories: repositories[index] ?? [] }]
        : [],
    ),
  )
}

const repoLabel = pullRequestRepoDisplay

/** Where focus is typing, so the page's single keys (/, r and Enter) leave it alone. */
const typing = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest(
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="menu"], .monaco-editor, .xterm',
  )

/**
 * Every pull request across the listed hosts' projects in one list, as GitHub's own page shows them across
 * repositories, with what only Ramu knows: the thread working on each one, replies an agent drafted, and the next step
 * that is yours. Open ones that need you come first, the rest by whose they are. A pull request whose repository several hosts have shows once. Choosing one shows it in full
 * beside the list, read from and acted on at the host it is on.
 */
export function PullRequestsPage() {
  useLanguage()
  const { activeHost, select } = useHostSelection()
  const [filter, setFilter] = useState<PullRequestFilter>('open')
  const state = filter === 'closed' ? 'closed' : 'open'
  // `pending` holds a host's repository until that host's list arrives and gives it a key.
  const [repoKey, setRepoKey] = useState<string>(ALL)
  const [identity, setIdentity] = useState<string>(ALL)
  const [pending, setPending] = useState<RepoTarget | null>(() => pendingRepo)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<MergedPullRequestRow | null>(null)
  const [wanted, setWanted] = useState<WantedPull | null>(() => pendingPull)
  // The pull request whose view opens on its reviewers, once.
  const [asking, setAsking] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<PullRequestListPrefs>(savedPrefs)
  const groupChoice = useFoldChoices()
  const groupOpen = (key: string) => groupChoice(`pull-requests:${key}`) ?? true
  const [contextRow, setContextRow] = useState<MergedPullRequestRow | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const open = useHostsPullRequests(false)
  const closed = useHostsPullRequests(true, state === 'closed')
  const lists = state === 'closed' ? closed : open
  const openPages = usePullRequestPages(open, false)
  const closedPages = usePullRequestPages(closed, true)
  const pages = state === 'closed' ? closedPages : openPages
  const hosts = lists.map((entry) => entry.host)
  const manyHosts = hosts.length > 1
  const hostName = (id: string) => hosts.find((host) => host.id === id)?.name ?? ''
  /** Where a pull request is worked on, in words: this computer by that name, any other host by its own. */
  const onHost = (id: string) =>
    id === ownHostId() ? t('On this computer') : t('On {0}', { '0': hostName(id) || t('another host') })

  const updatePrefs = (patch: Partial<PullRequestListPrefs>) => {
    setPrefs((current) => {
      const next = { ...current, ...patch }
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next))
        localStorage.setItem(SORT_KEY, next.sort)
      } catch {
        // The choice still applies until the page closes.
      }
      return next
    })
  }

  useEffect(() => {
    pendingRepo = null
    const onFilter = (event: Event) => {
      const repo = (event as CustomEvent<RepoTarget | null>).detail
      setPending(repo)
      if (!repo) setRepoKey(ALL)
      setSelected(null)
      pendingRepo = null
    }
    window.addEventListener(FILTER_EVENT, onFilter)
    pendingPull = null
    const onSelect = (event: Event) => {
      setWanted((event as CustomEvent<WantedPull>).detail)
      pendingPull = null
    }
    window.addEventListener(SELECT_EVENT, onSelect)
    return () => {
      window.removeEventListener(FILTER_EVENT, onFilter)
      window.removeEventListener(SELECT_EVENT, onSelect)
    }
  }, [])

  const refetchAll = () => Promise.all(lists.map(({ query }) => query.refetch()))
  const latestRefetch = useRef(refetchAll)
  latestRefetch.current = refetchAll
  useEffect(() => {
    const refresh = () => void latestRefetch.current()
    window.addEventListener('ramu:git-updated', refresh)
    return () => window.removeEventListener('ramu:git-updated', refresh)
  }, [])

  const hostLists = lists.map(({ host }, index) => ({ host: host.id, repositories: pages.repositories[index] ?? [] }))
  // Each host's repositories, labelled with the host when the page lists several.
  const repositories: (RepositoryPullRequests & { host: string })[] = hostLists.flatMap(({ host, repositories }) =>
    repositories.map((repo) => ({ ...repo, host })),
  )
  const away = awayHosts(hosts)
  // A repository several hosts have opens on one that answers.
  const preferred = [activeHost, ownHostId(), ...hosts.map((host) => host.id)].filter((id) => !away.has(id))
  const allRows = mergedPullRequestRows(hostLists, preferred)
  // Each open pull request's place in its stack, found within its own repository's list.
  const stackPlace = new Map(repositories.flatMap((repo) => [...stackPlaces(repo.pullRequests)]))

  // A pull request opened from a link shows once the list that holds it has arrived.
  const listsArrived =
    lists.length > 0 && lists.every(({ query, data }) => !query.isLoading && !data?.some((repo) => repo.reading))
  const wantedKey = wanted ? pullRequestLinkKey(wanted.url) : null
  const wantedRow = wantedKey ? allRows.find((row) => pullRequestLinkKey(row.pr.url) === wantedKey) : undefined
  useEffect(() => {
    if (!wanted) return
    if (wanted.closed && state !== 'closed') return setFilter('closed')
    // Lists that arrived without it will not gain it later; holding on would select it at some unrelated moment.
    if (!wantedRow) {
      if (!listsArrived) return
      // Merged or closed since whoever linked it last read it: the closed list has it.
      return setWanted(state === 'closed' ? null : { ...wanted, closed: true })
    }
    setRepoKey(ALL)
    setSelected(wantedRow)
    setAsking(wanted.askReviewers ? wantedRow.pr.url : null)
    setWanted(null)
  }, [wanted, wantedRow, state, listsArrived])

  // One opened while only an account's search had it moves to its project once the project lists it.
  const place = selected?.outside
    ? allRows
        .find((row) => row.pr.url === selected.pr.url)
        ?.sources.find((row) => row.host === selected.host && !row.outside)
    : undefined
  useEffect(() => {
    if (place) setSelected((now) => (now?.pr.url === place.pr.url ? { ...now, ...place } : now))
  }, [place?.repoId, place?.pr.url]) // eslint-disable-line react-hooks/exhaustive-deps -- once per place found

  const pendingKey = pending
    ? repositories.find((repo) => repo.host === pending.host && repo.repoId === pending.repoId)
    : undefined
  useEffect(() => {
    if (!pendingKey) return
    setRepoKey(pullRequestRepoKey(pendingKey))
    setPending(null)
  }, [pendingKey])

  const identityHosts = lists.map(({ host }) => host.id)
  const identitySnapshots = useHostsIdentities(identityHosts)
  const identityList = identityChoices(identitySnapshots)
  const onlyIdentity = chosenIdentity(identityList, identity)
  // A repository in no project was found through an account rather than a project, so it shows under every identity.
  const inIdentity = (entry: { host: string; projectId: string; outside?: boolean }) =>
    !onlyIdentity ||
    !!entry.outside ||
    onlyIdentity.ids.includes(
      threadIdentity(identitySnapshots[identityHosts.indexOf(entry.host)] ?? null, entry.projectId) ?? '',
    )
  // The repository picker also narrows to one service: a value of `service:<id>`.
  const inScope = (entry: {
    host: string
    projectId: string
    outside?: boolean
    projectName: string
    repoName: string
    service?: ForgeService
    pullRequests?: PullRequestSummary[]
  }) =>
    inIdentity(entry) &&
    (repoKey === ALL ||
      (repoKey.startsWith(SERVICE)
        ? repositoryService(entry) === repoKey.slice(SERVICE.length)
        : pullRequestRepoKey(entry) === repoKey))
  const scoped = allRows.filter((row) => inScope(row) && matchesPullRequestRow(row, search))
  const stateRows = scoped.filter(
    (row) => inPullRequestFilter(row, filter) && (state === 'closed' || !prefs.hideDrafts || !row.pr.draft),
  )
  const sorted = sortPullRequestRows(stateRows, prefs.sort)
  const groups = groupPullRequestRows(sorted, prefs.grouping, filter)
  // Visible rows in the order drawn, which the arrow keys follow (collapsed groups are skipped).
  const rows = groups.flatMap((entry) => (entry.kind !== 'all' && !groupOpen(entry.key) ? [] : entry.rows))
  // A mark for the computer says something only when the rows are not all on the same one.
  const spansHosts = new Set(sorted.flatMap((row) => row.sources.map((source) => source.host))).size > 1
  const attention = repositories.filter((repo) => inScope(repo) && needsAccess(repo))
  const reachable = repositories.filter((repo) => repo.availability === 'ready' && !repo.error)
  const reading = [
    ...new Set(repositories.filter((repo) => repo.reading && inScope(repo)).map((repo) => repo.repoName)),
  ]
  const loading = lists.some(({ query }) => query.isLoading)
  const settled = (lists.some(({ query }) => query.isSuccess) || rows.length > 0) && !loading
  const load = useLoadState({ hasData: rows.length > 0, loading: loading || reading.length > 0 })
  // A connected host that could not answer has a notice above the list; one that is offline is on the line under it.
  const failing = lists.filter(({ host, query }) => host.status === 'connected' && query.isError)
  const offline = {
    hosts,
    away,
    saved: (id: string) => {
      const query = lists.find(({ host }) => host.id === id)?.query
      if (!query?.data) return null
      return { at: query.dataUpdatedAt || keptReadAt(id, 'forge.allPullRequests', state === 'closed') }
    },
  }
  const offlineEmpty = useOfflineEmpty(offline, <GitPullRequest />)
  const updatedAt = Math.max(0, ...lists.map(({ query }) => query.dataUpdatedAt))
  const openMerged = mergedPullRequestRows(
    open.map(({ host }, index) => ({ host: host.id, repositories: openPages.repositories[index] ?? [] })),
    preferred,
  ).filter((row) => row.pr.state === 'open')
  const inScopeRepos = repositories.filter(inScope)
  const moreToLoad = hasMorePullRequests(inScopeRepos, state)
  const cappedNotes = cappedPullRequestLists(inScopeRepos, state).map(({ repoName, count }) =>
    t('Showing the first {0} pull requests of {1}', { '0': String(count), '1': repoName }),
  )
  const openCount = openMerged.length
  const customized = isCustomizedPullRequestListPrefs(prefs)
  const filterCount = [!!search.trim(), repoKey !== ALL, !!onlyIdentity, state === 'open' && prefs.hideDrafts].filter(
    Boolean,
  ).length
  const clearFilters = () => {
    setSearch('')
    setRepoKey(ALL)
    setIdentity(ALL)
    if (prefs.hideDrafts) updatePrefs({ hideDrafts: false })
  }

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all(lists.filter(({ host }) => host.status === 'connected').map(({ refresh }) => refresh()))
      // The one Refresh reads the open pull request again too.
      window.dispatchEvent(new Event(PULL_REQUEST_REFRESH))
    } finally {
      setRefreshing(false)
    }
  }
  const latestRefresh = useRef(refresh)
  latestRefresh.current = refresh

  /** Opens the thread working on a pull request, on the host it is on; false when no thread works on it. */
  const openThread = (entry: MergedPullRequestRow) => {
    const thread = entry.threads.at(-1)
    if (!thread) return false
    select(entry.host, { kind: 'task', taskId: thread.taskId })
    return true
  }

  const services = [...new Set(repositories.flatMap((repo) => repositoryService(repo) ?? []))]
  // One option per repository, however many hosts have it.
  const uniqueRepos = [...new Map(repositories.map((repo) => [pullRequestRepoKey(repo), repo])).values()]

  const contextItems: MenuEntry[] = contextRow
    ? [
        ...(contextRow.threads.length
          ? [
              {
                key: 'thread',
                label: t('Open thread'),
                title: contextRow.threads.at(-1)!.title,
                onSelect: () => {
                  openThread(contextRow)
                },
              },
            ]
          : []),
        {
          key: 'open-external',
          label: t('Open on {0}', { '0': FORGE_NAMES[contextRow.service] }),
          onSelect: () => {
            void ramu.invoke('app.openExternal', contextRow.pr.url).catch(() => {})
          },
        },
        {
          key: 'copy-link',
          label: t('Copy link'),
          onSelect: () => {
            void copyText(contextRow.pr.url)
          },
        },
        ...(uniqueRepos.length > 1 && repoKey !== pullRequestRepoKey(contextRow)
          ? [
              {
                key: 'filter-repo',
                label: t('Filter to {0}', { '0': repoLabel(contextRow) }),
                onSelect: () => {
                  setRepoKey(pullRequestRepoKey(contextRow))
                  setSelected(null)
                },
              },
            ]
          : []),
      ]
    : []
  const rowContext = useContextMenu(t('Pull request actions'), contextItems)

  const row = (entry: MergedPullRequestRow) => {
    const { pr } = entry
    const thread = entry.threads.at(-1)
    const { badge } = pullRequestStatusOf(entry)
    const elsewhere = entry.sources.slice(1).map((source) => hostName(source.host))
    const waiting = pullRequestWaitingDetail(entry.stage, pr.waiting, t)
    return (
      <Row
        key={pr.url}
        data-pr-url={pr.url}
        tooltip={[
          pr.title,
          pr.author,
          waiting ?? '',
          thread ? t('In {0}', { '0': thread.title }) : '',
          pr.labels?.join(', ') ?? '',
        ]
          .filter(Boolean)
          .join(' · ')}
        lead={<PullRequestIcon pr={pr} state={badge} size={15} tinted />}
        lines={2}
        title={<span className={cn(pr.draft && 'text-muted-foreground')}>{pr.title}</span>}
        reason={
          <span className="flex min-w-0 items-center gap-1.5">
            <BrandIcon brand={forgeBrand(entry.service)} size={12} className="flex-none" />
            <PullRequestName
              repository={uniqueRepos.length > 1 ? entry.repoName : null}
              number={pullRequestRef(entry.service, pr.number)}
              title={`${FORGE_NAMES[entry.service]} · ${repoLabel(entry)}`}
              className="text-(--text-3)"
            />
            {stackPlace.has(pr.url) && (
              <span
                className="inline-flex flex-none items-center gap-1 text-(--text-3) tabular-nums"
                title={t('Stack · {0} of {1}', {
                  '0': stackPlace.get(pr.url)!.position,
                  '1': stackPlace.get(pr.url)!.total,
                })}
              >
                <span aria-hidden="true">·</span>
                <Layers size={11} className="ml-0.5" aria-hidden="true" />
                {stackPlace.get(pr.url)!.position}/{stackPlace.get(pr.url)!.total}
              </span>
            )}
            {prefs.showAuthor && pr.author && (
              <span className="hidden flex-none items-center gap-1 text-(--text-3) @min-[440px]:inline-flex">
                <span aria-hidden="true">·</span>
                <CommentAvatar name={pr.author} url={pr.authorAvatarUrl} size={14} />
                <span>{pr.author}</span>
              </span>
            )}
            {/* Open review threads beside where it lives, as one more fact about it, not a column of their own. */}
            {!!pr.openThreads && badge.key !== 'conversations' && (
              <span
                className="hidden flex-none items-center gap-0.5 text-(--text-3) tabular-nums @min-[440px]:inline-flex"
                title={t('Open review threads')}
              >
                <span aria-hidden="true">·</span>
                <MessageSquare size={12} className="ml-1" aria-hidden="true" />
                {pr.openThreads}
              </span>
            )}
            {thread && (
              <span
                className="inline-flex flex-none items-center gap-1 text-(--text-3)"
                title={t('In {0}', { '0': thread.title })}
                aria-label={t('Linked thread')}
              >
                <span aria-hidden="true">·</span>
                <ThreadGlyph size={11} className="ml-0.5" aria-hidden="true" />
              </span>
            )}
            {waiting && !selected && (
              <span className="min-w-0 truncate text-(--text-3)" title={waiting}>
                · {waiting}
              </span>
            )}
          </span>
        }
        aside={
          <>
            {prefs.showDiffSize && (
              /* Its size, in a column of its own so a list of them scans down one column; a narrow list drops it first. */
              <span
                className="hidden min-w-16 flex-none @min-[480px]:inline-block whitespace-nowrap text-right font-mono text-caption tabular-nums opacity-70"
                title={
                  pr.additions !== undefined && pr.deletions !== undefined
                    ? t('{0} lines added, {1} removed', { '0': pr.additions, '1': pr.deletions })
                    : undefined
                }
              >
                {pr.additions !== undefined && pr.deletions !== undefined && (
                  <>
                    <span className="text-ok">+{lineCount(pr.additions)}</span>{' '}
                    <span className="text-bad">−{lineCount(pr.deletions)}</span>
                  </>
                )}
              </span>
            )}
            <StateWord state={badge} title={waiting ?? undefined} className="font-medium" />
            {spansHosts && (
              <span
                className="inline-flex w-3.5 justify-center text-(--text-3) opacity-70"
                title={
                  elsewhere.length
                    ? t('Opens on {0}. Also on {1}', { '0': hostName(entry.host), '1': elsewhere.join(', ') })
                    : onHost(entry.host)
                }
              >
                <DeviceIcon name={hostName(entry.host)} size={13} />
              </span>
            )}
            <span className="inline-block min-w-7 text-right text-(--text-3) tabular-nums">
              {timeAgo(pullRequestRowTime(pr))}
            </span>
          </>
        }
        selected={selected?.pr.url === pr.url}
        offline={away.has(entry.host)}
        onClick={() => {
          setAsking(null)
          setSelected(entry)
        }}
        onContextMenu={(event) => {
          setContextRow(entry)
          rowContext.onContextMenu(event)
        }}
      />
    )
  }

  const root = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  /** Up and down move through the list, opening each pull request as a mail list does; Enter opens its thread. */
  const move = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter' && selected && !typing(event.target) && openThread(selected)) {
      event.preventDefault()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    if (!rows.length) return
    event.preventDefault()
    const at = rows.findIndex((entry) => entry.pr.url === selected?.pr.url)
    const step = event.key === 'ArrowDown' ? 1 : -1
    const index = at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + step))
    const next = rows[index]!
    setSelected(next)
    listRef.current?.querySelector<HTMLElement>(`[data-pr-url="${CSS.escape(next.pr.url)}"]`)?.focus()
  }
  // `/` searches and `r` refreshes from anywhere on the page when focus is not typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const node = root.current
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (!node?.isConnected || !node.checkVisibility() || typing(event.target)) return
      if (event.key === '/') {
        event.preventDefault()
        searchRef.current?.querySelector('input')?.focus()
      } else if (event.key === 'r') {
        event.preventDefault()
        void latestRefresh.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  // The chosen row stays in view however it was chosen; nothing scrolls smoothly, since keys may have moved it.
  const selectedUrl = selected?.pr.url
  useLayoutEffect(() => {
    if (!selectedUrl) return
    listRef.current
      ?.querySelector(`[data-pr-url="${CSS.escape(selectedUrl)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [selectedUrl])

  const repoOptions = [
    { value: ALL, label: t('All repositories') },
    // With more than one service, each can be chosen whole, and each repository says which it is on.
    ...(services.length > 1
      ? services.map((service) => ({
          value: `${SERVICE}${service}`,
          label: t('All on {0}', { '0': FORGE_NAMES[service] }),
        }))
      : []),
    ...uniqueRepos.map((repo) => {
      const service = repositoryService(repo)
      return {
        value: pullRequestRepoKey(repo),
        label: services.length > 1 && service ? `${repoLabel(repo)} · ${FORGE_NAMES[service]}` : repoLabel(repo),
      }
    }),
  ]

  const empty =
    offlineEmpty ??
    (settled && !reading.length && !rows.length && (
      <Empty className={PAGE_EMPTY_CLASS}>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <GitPullRequest />
          </EmptyMedia>
          <EmptyTitle>
            {!reachable.length && !attention.length
              ? t('No repositories with a hosting service')
              : filterCount > 0
                ? t('No pull requests match these filters')
                : state === 'closed'
                  ? t('No merged or closed pull requests')
                  : filter === 'open'
                    ? t('No open pull requests')
                    : t('No pull requests here')}
          </EmptyTitle>
          <EmptyDescription>
            {!reachable.length && !attention.length
              ? t('Publish a repository to GitHub, GitLab, Bitbucket or Azure DevOps to see its pull requests here.')
              : filterCount > 0 || filter === 'open' || filter === 'closed'
                ? t('Try another repository or search.')
                : t('Try another tab or repository.')}
          </EmptyDescription>
        </EmptyHeader>
        {filterCount > 0 && (
          <EmptyContent>
            <Button variant="secondary" size="sm" onClick={clearFilters}>
              {t('Clear filters')}
            </Button>
          </EmptyContent>
        )}
      </Empty>
    ))

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {rowContext.menu}
      <PageHeader
        icon={GitPullRequest}
        title={t('Pull requests')}
        tabs={
          <PageTabs
            label={t('Show')}
            value={filter}
            onChange={(next) => {
              setFilter(next)
              setSelected(null)
            }}
            tabs={PULL_REQUEST_FILTERS.map((value) => ({
              value,
              label: t(PULL_REQUEST_FILTER_LABEL[value]),
              ...(value === 'open' ? { count: openCount } : {}),
            }))}
          />
        }
        actions={
          <>
            <PullRequestViewsMenu
              hostId={activeHost}
              current={{
                filter,
                repo: repoKey,
                search,
                sort: prefs.sort,
                grouping: prefs.grouping,
                hideDrafts: prefs.hideDrafts,
              }}
              onApply={(view) => {
                setFilter(view.filter)
                setRepoKey(view.repo)
                setSearch(view.search)
                updatePrefs({ sort: view.sort, grouping: view.grouping, hideDrafts: view.hideDrafts })
                setSelected(null)
              }}
            />
            <RefreshButton
              label={t('Refresh pull requests')}
              title={`${t('Refresh')} (r)`}
              updatedAt={updatedAt}
              busy={refreshing}
              onClick={() => void refresh()}
            />
          </>
        }
      />
      <ListDetail
        label={t('Pull requests')}
        keeps={BESIDE_PULL_REQUEST}
        onClose={() => setSelected(null)}
        list={
          <>
            {/* Nothing to search until a repository has a hosting service. */}
            {(reachable.length > 0 || attention.length > 0) && (
              <ListTools
                label={t('Search pull requests')}
                placeholder={t('Search title, author, branch or repository')}
                query={search}
                searchRef={searchRef}
                filters={[
                  ...(identityList.length > 0
                    ? [
                        {
                          key: 'identity',
                          label: t('Identity'),
                          value: onlyIdentity?.key ?? ALL,
                          none: ALL,
                          search: t('Search…'),
                          clearLabel: t('Clear identity filter'),
                          options: [
                            { value: ALL, label: t('All identities') },
                            ...identityList.map((choice) => ({ value: choice.key, label: choice.label })),
                          ],
                        },
                      ]
                    : []),
                  ...(uniqueRepos.length > 1
                    ? [
                        {
                          key: 'repository',
                          label: t('Repository'),
                          value: repoKey,
                          none: ALL,
                          search: t('Search repositories'),
                          clearLabel: t('Clear repository filter'),
                          options: repoOptions,
                        },
                      ]
                    : []),
                ]}
                onChange={(key, value) => {
                  if (key === 'query') return setSearch(value)
                  if (key === 'identity') setIdentity(value)
                  else setRepoKey(value)
                  setSelected(null)
                }}
                narrowed={filterCount}
                onClear={clearFilters}
              >
                <CustomizePullRequests
                  prefs={prefs}
                  showHideDrafts={state === 'open'}
                  compact={!!selected}
                  customized={customized}
                  onChange={updatePrefs}
                  onReset={() => updatePrefs(DEFAULT_PULL_REQUEST_LIST_PREFS)}
                />
              </ListTools>
            )}
            <div
              ref={listRef}
              className="@container flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-3 scroll-fade-y"
              onKeyDown={move}
            >
              <div className="flex flex-col gap-1 px-2 empty:hidden">
                <RepositoryAccessNotices
                  repos={attention}
                  hosts={failing.map(({ host, query }) => ({
                    host,
                    error: errorText(query.error),
                    onRetry: () => void query.refetch(),
                  }))}
                  hostName={hostName}
                  manyHosts={manyHosts}
                  onRetry={() => void refresh()}
                  retrying={refreshing}
                />
              </div>
              <OfflineHostsLine {...offline} />
              {load.state === 'first-load' && !reading.length && <LoadingLine />}
              {groups.map((entry, index) => {
                if (entry.kind === 'all') {
                  return (
                    <div key={entry.key} className="flex flex-col pt-2">
                      {entry.rows.map((item) => row(item))}
                    </div>
                  )
                }
                const Icon = entry.kind === 'repo' ? RepositoryGlyph : GROUP_ICONS[entry.kind]
                const label = entry.kind === 'repo' ? entry.label : t(entry.label)
                const isOpen = groupOpen(entry.key)
                const sectionId = `pr-group-${entry.key}`
                return (
                  <section key={entry.key} aria-label={label} className={cn('flex flex-col', index > 0 && 'pt-3')}>
                    <SectionHead
                      title={label}
                      icon={Icon}
                      count={entry.rows.length}
                      open={isOpen}
                      onToggle={() => setFoldChoice(`pull-requests:${entry.key}`, !isOpen)}
                      controls={sectionId}
                    />
                    {isOpen && (
                      <div id={sectionId} className="flex flex-col">
                        {entry.rows.map((item) => row(item))}
                      </div>
                    )}
                  </section>
                )
              })}
              {empty}
              {/* After the rows, or after the empty state when the pages read so far hold none that match. */}
              {settled && (
                <LoadMoreRow
                  label={t('Load more pull requests')}
                  more={moreToLoad}
                  loading={pages.loading}
                  error={pages.error}
                  notes={cappedNotes}
                  onLoadMore={() => void pages.loadMore()}
                />
              )}
              <StillReading names={reading} />
            </div>
          </>
        }
        detail={
          selected ? (
            <HostContent
              key={`${selected.host}\n${selected.pr.url}`}
              host={selected.host}
              fallback={
                <div className="flex-1 p-6">
                  <LoadingLine />
                </div>
              }
            >
              <PullRequestView
                askReviewers={asking === selected.pr.url}
                onOpenPullRequest={(next) => {
                  // A merged layer the list no longer shows opens in the same place; its view reads it by its link.
                  const found = allRows.find((entry) => entry.pr.url === next.url)
                  setSelected(found ?? { ...selected, pr: { ...selected.pr, ...next } })
                }}
                onConnected={(place) => setSelected({ ...selected, ...place, outside: false })}
                taskId={projectCtx(selected.projectId)}
                agentWorking={allRows.find((entry) => entry.pr.url === selected.pr.url)?.stage === 'agent-working'}
                place={
                  manyHosts ? (
                    <PullRequestHost
                      row={selected}
                      name={(id) => hostPlaceName(id, hostName(id))}
                      status={(id) => hosts.find((host) => host.id === id)?.status ?? 'offline'}
                      onChange={(source) => setSelected({ ...selected, ...source })}
                    />
                  ) : null
                }
                view={{
                  kind: 'pull-request',
                  id: `pull-request:${selected.pr.url}`,
                  repoId: selected.repoId,
                  url: selected.pr.url,
                  number: selected.pr.number,
                  title: selected.pr.title,
                }}
              />
            </HostContent>
          ) : null
        }
      />
    </div>
  )
}

/** List order, grouping, draft filter and row display choices in one popover, saved on this device. */
function CustomizePullRequests({
  prefs,
  showHideDrafts,
  compact,
  customized,
  onChange,
  onReset,
}: {
  prefs: PullRequestListPrefs
  showHideDrafts: boolean
  /** Narrow list beside an open detail pane: icon-only chip so Search keeps room. */
  compact: boolean
  customized: boolean
  onChange: (patch: Partial<PullRequestListPrefs>) => void
  onReset: () => void
}) {
  const option = <T extends string>(value: T, current: T, label: string, onPick: (next: T) => void) => (
    <Button
      key={value}
      variant="ghost"
      size="xs"
      role="radio"
      aria-checked={current === value}
      className={cn('h-7 justify-between px-2 font-normal', current === value && 'bg-accent text-foreground')}
      onClick={() => onPick(value)}
    >
      <span>{label}</span>
      {current === value && <Check size={12} className="flex-none text-foreground" aria-hidden="true" />}
    </Button>
  )

  return (
    <Popover>
      <PopoverTrigger
        render={
          <ToolbarButton
            square={compact}
            aria-label={t('Customize list')}
            title={t('Customize list')}
            className={customized ? FILTER_CHOSEN : undefined}
          >
            <SlidersHorizontal size={13} aria-hidden="true" />
            {!compact && <span>{t('Customize')}</span>}
          </ToolbarButton>
        }
      />
      <PopoverContent align="end" sideOffset={6} className="w-60 gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-control font-semibold text-foreground">{t('Customize')}</span>
          {customized && (
            <Button variant="ghost" size="sm" onClick={onReset}>
              {t('Reset')}
            </Button>
          )}
        </div>
        <div className="flex flex-col gap-1" role="radiogroup" aria-label={t('Sort')}>
          <span className="px-2 text-caption font-medium text-(--text-3)">{t('Sort')}</span>
          {PULL_REQUEST_SORTS.map((value) =>
            option<PullRequestSort>(value, prefs.sort, t(PULL_REQUEST_SORT_LABEL[value]), (sort) => onChange({ sort })),
          )}
        </div>
        <div
          className="flex flex-col gap-1 border-t border-(--line) pt-2.5"
          role="radiogroup"
          aria-label={t('Group by')}
        >
          <span className="px-2 text-caption font-medium text-(--text-3)">{t('Group by')}</span>
          {PULL_REQUEST_GROUPINGS.map((value) =>
            option<PullRequestGrouping>(value, prefs.grouping, t(PULL_REQUEST_GROUPING_LABEL[value]), (grouping) =>
              onChange({ grouping }),
            ),
          )}
        </div>
        <div className="flex flex-col gap-1.5 border-t border-(--line) pt-2.5">
          <span className="px-1 text-caption font-medium text-(--text-3)">{t('Show on rows')}</span>
          {showHideDrafts && (
            <label className="flex cursor-default items-center gap-2 px-1 text-caption text-foreground">
              <Checkbox
                checked={prefs.hideDrafts}
                onCheckedChange={(checked) => onChange({ hideDrafts: checked === true })}
              />
              {t('Hide drafts')}
            </label>
          )}
          <label className="flex cursor-default items-center gap-2 px-1 text-caption text-foreground">
            <Checkbox
              checked={prefs.showAuthor}
              onCheckedChange={(checked) => onChange({ showAuthor: checked === true })}
            />
            {t('Author')}
          </label>
          <label className="flex cursor-default items-center gap-2 px-1 text-caption text-foreground">
            <Checkbox
              checked={prefs.showDiffSize}
              onCheckedChange={(checked) => onChange({ showDiffSize: checked === true })}
            />
            {t('Diff size')}
          </label>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/**
 * Which host the open pull request is read from and worked on: its thread and checkout live there. When several hosts
 * have its repository, the person can move it to another one that is connected.
 */
function PullRequestHost({
  row,
  name,
  status,
  onChange,
}: {
  row: MergedPullRequestRow
  name: (host: string) => string
  status: (host: string) => ComputerStatus
  onChange: (source: MergedPullRequestRow['sources'][number]) => void
}) {
  const choices = row.sources.filter(
    (source) => !source.outside && (source.host === row.host || status(source.host) === 'connected'),
  )
  return (
    <HostPicker
      label={t('Host for this pull request')}
      value={row.host}
      hosts={(choices.length ? choices : [row]).map(({ host }) => ({
        id: host,
        name: name(host),
        status: status(host),
      }))}
      onChange={(host) => {
        const source = choices.find((entry) => entry.host === host)
        if (source) onChange(source)
      }}
    />
  )
}

/** A diff's line count as a short column entry: whole below ten thousand, then in thousands (42k), as GitHub's lists do. */
export function lineCount(lines: number): string {
  return lines < 10_000 ? String(lines) : `${Math.round(lines / 1000)}k`
}
