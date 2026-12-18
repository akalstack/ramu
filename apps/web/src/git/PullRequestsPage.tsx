import { forgeBrand } from '@ramu/shared/brands'
import { BrandIcon } from '@/components/brand-icon'
import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { keptPullRequestRead } from './keptPullRequests'
import { usePullRequestPages } from './pullRequestPages'
import { LoadMoreRow } from '@/components/load-more-row'
import { cappedPullRequestLists, hasMorePullRequests } from '@ramu/shared/pullRequestPages'
import { PullRequestViewsMenu } from './PullRequestViews'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { stackPlaces } from '@ramu/shared/pullRequestStacks'
import {
  Check,
  CheckCircle2,
  Clock,
  Eye,
  FolderGit2,
  GitPullRequest,
  GitPullRequestDraft,
  Layers,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  SlidersHorizontal,
  User,
  X,
  type LucideIcon,
  Bell,
  BellOff,
} from '@/icons'
import { Button } from '@/components/desktop-button'
import { Checkbox } from '@/components/desktop-checkbox'
import { ListDetail } from '@/components/list-detail'
import { SearchField } from '@/components/search-field'
import { Row } from '@/components/list-row'
import { PAGE_EMPTY_CLASS, PageTabs } from '@/components/page-tabs'
import { PageHeader } from '@/components/page-header'
import { ChipMenu } from '@/components/chip-menu'
import { CHIP_CLASS } from '@/components/button-classes'
import { LoadingLine } from '@/components/loading-line'
import { useLoadState } from '../lib/useLoadState'
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { ForgeService, RepositoryPullRequests } from '@ramu/shared/types'
import {
  DEFAULT_PULL_REQUEST_LIST_PREFS,
  FORGE_NAMES,
  PULL_REQUEST_FILTER_LABEL,
  PULL_REQUEST_GROUPINGS,
  PULL_REQUEST_GROUPING_LABEL,
  PULL_REQUEST_OPEN_FILTERS,
  PULL_REQUEST_SORTS,
  PULL_REQUEST_SORT_LABEL,
  inPullRequestFilter,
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
  type PullRequestGrouping,
  type PullRequestListPrefs,
  type PullRequestOpenFilter,
  type PullRequestSort,
} from '@ramu/shared/pullRequests'
import {
  EMPTY_PULL_REQUEST_ATTENTION,
  pullRequestAttention,
  pullRequestSignature,
  type AttentionContext,
  type PullRequestAttention,
} from '@ramu/shared/pullRequestAttention'
import { groupPullRequestRows, type PullRequestCategory } from '@ramu/shared/pullRequestCategories'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { Dropdown, timeAgo, useContextMenu, type MenuEntry } from '../Menu'
import { Combobox } from '@/components/combobox'
import { ipcQueryKeyOn } from '../dataQueries'
import { copyText, ramu } from '../ipc'
import { HostContent } from '../workspace/HostContent'
import { useHostSelection } from '../workspace/HostSelection'
import { useScopedHosts } from '../workspace/computers'
import { projectCtx, type useWorkspace } from '../workspace/workspace'
import { ownHostId } from '../hosts'
import { DeviceIcon } from '@/components/device-icon'
import { RepositoryAccessNotices } from './RepositoryAccessNotices'
import { needsAccess } from '@ramu/shared/pullRequestAccess'
import { queryInvokerFor } from './hostQuery'
import { errorText } from '../lib/errors'
import { pullRequestStateOf } from '@ramu/shared/pullRequestState'
import { CommentAvatar } from './CommentAvatar'
import { ListStateBadges, PullRequestIcon } from './PullRequestIcon'
import { PullRequestView } from './PullRequestView'
import { SectionHead } from '../sidebar/projects/SectionHead'
import { identityChoices, threadIdentity } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'

const ALL = ''
const SERVICE = 'service:'
const SORT_KEY = 'ramu.pull-requests-sort'
const PREFS_KEY = 'ramu.pull-requests-prefs'
const CHOSEN = 'bg-(--selected) text-foreground hover:bg-(--selected)'
const GROUP_ICONS: Record<PullRequestCategory, LucideIcon> = {
  review: Eye,
  yours: User,
  ready: CheckCircle2,
  waiting: Clock,
  draft: GitPullRequestDraft,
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
  pendingPull = { url, closed, askReviewers }
  window.dispatchEvent(new CustomEvent(SELECT_EVENT, { detail: pendingPull }))
  ws.setSidebar('pulls')
}

/** Opens the Pull requests page, narrowed to one repository when given. */
export function showPullRequests(ws: ReturnType<typeof useWorkspace>, repo: RepoTarget | null = null) {
  pendingRepo = repo
  window.dispatchEvent(new CustomEvent(FILTER_EVENT, { detail: repo }))
  ws.setSidebar('pulls')
}

/** Every repository's pull requests on each listed host, refreshed while the window has focus. */
function useHostsPullRequests(includeClosed: boolean, enabled = true) {
  const hosts = useScopedHosts()
  // Hosts whose next read skips the host's cache: Refresh asks once, rather than forcing a read and then refetching.
  const forced = useRef(new Set<string>())
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'forge.allPullRequests', includeClosed),
      queryFn: () => {
        const force = forced.current.delete(host.id)
        return queryInvokerFor(host.id)('forge.allPullRequests', includeClosed, force)
      },
      ...keptPullRequestRead(host.id, 'forge.allPullRequests', includeClosed),
      // An offline host is named on the page instead; it lists again once it is back.
      enabled: enabled && host.status === 'connected',
      refetchInterval: () => (document.hasFocus() ? 300_000 : false),
    })),
  })
  return hosts.map((host, index) => ({
    host,
    query: results[index]!,
    refresh: () => {
      forced.current.add(host.id)
      return results[index]!.refetch()
    },
  }))
}

/**
 * What the Pull requests count and sections hold back: pull requests the person opened since they last changed,
 * muted repositories, and the person's logins, from every host the window reaches. An older host that has no such
 * store answers nothing and holds nothing back.
 */
export function usePullRequestAttention() {
  const hosts = useScopedHosts()
  const queryClient = useQueryClient()
  const lists = useHostsPullRequests(false)
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'forge.pullRequestAttention'),
      queryFn: (): Promise<PullRequestAttention> =>
        queryInvokerFor(host.id)('forge.pullRequestAttention').catch(() => EMPTY_PULL_REQUEST_ATTENTION),
      enabled: host.status === 'connected',
      staleTime: 30_000,
    })),
  })
  const data = results.map((result) => result.data)
  const viewerKey = lists.flatMap(({ query }) => (query.data ?? []).map((repo) => repo.viewer ?? '')).join('\n')
  const ctx = useMemo<AttentionContext>(() => {
    const seen: NonNullable<AttentionContext['seen']> = {}
    const mutedRepos = new Set<string>()
    for (const entry of data) {
      for (const [url, mark] of Object.entries(entry?.seen ?? {}))
        if (!seen[url] || seen[url].at < mark.at) seen[url] = mark
      for (const key of Object.keys(entry?.muted ?? {})) mutedRepos.add(key)
    }
    return { seen, mutedRepos, viewers: [...new Set(viewerKey.split('\n').filter(Boolean))] }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `data` is rebuilt each render; its parts are in the key
  }, [results.map((result) => result.dataUpdatedAt).join(','), viewerKey])
  const refresh = (host: string) =>
    void queryClient.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'forge.pullRequestAttention') })
  return {
    ctx,
    /** The person opened it: it leaves the count until something new happens on it. */
    markSeen: (row: MergedPullRequestRow) => {
      if (row.pr.state !== 'open') return
      const signature = pullRequestSignature(row.pr)
      if (ctx.seen?.[row.pr.url]?.signature === signature) return
      for (const source of row.sources)
        void queryInvokerFor(source.host)('forge.markPullRequestSeen', row.pr.url, signature).then(
          () => refresh(source.host),
          () => {},
        )
    },
    setMuted: (row: MergedPullRequestRow, muted: boolean) => {
      for (const source of row.sources)
        void queryInvokerFor(source.host)(
          'forge.setRepositoryMuted',
          pullRequestRepoKey(row),
          [source.repoId],
          muted,
        ).then(
          () => refresh(source.host),
          () => {},
        )
    },
  }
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
 * that is yours. Open ones are grouped by whose move it is and what is ready by default, one row each ending
 * on its stage in a word. A pull request whose repository several hosts have shows once. Choosing one shows it in full
 * beside the list, read from and acted on at the host it is on.
 */
export function PullRequestsPage() {
  useLanguage()
  const { activeHost, select } = useHostSelection()
  // The list shows open pull requests by what they need, or the merged and closed ones newest first.
  const [state, setState] = useState<'open' | 'closed'>('open')
  const [openFilter, setOpenFilter] = useState<PullRequestOpenFilter>('open')
  // `pending` holds a host's repository until that host's list arrives and gives it a key.
  const [repoKey, setRepoKey] = useState<string>(ALL)
  const [identity, setIdentity] = useState<string>(ALL)
  const [pending, setPending] = useState<RepoTarget | null>(() => pendingRepo)
  const [search, setSearch] = useState('')
  const attention = usePullRequestAttention()
  const [selected, setSelected] = useState<MergedPullRequestRow | null>(null)
  const [wanted, setWanted] = useState<WantedPull | null>(() => pendingPull)
  // The pull request whose view opens on its reviewers, once.
  const [asking, setAsking] = useState<string | null>(null)
  const [prefs, setPrefs] = useState<PullRequestListPrefs>(savedPrefs)
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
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
  const connected = (id: string) => hosts.some((host) => host.id === id && host.status === 'connected')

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
  const toggleGroup = (key: string) =>
    setCollapsed((current) => {
      const next = new Set(current)
      if (!next.delete(key)) next.add(key)
      return next
    })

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
  const preferred = [activeHost, ownHostId()]
  const allRows = mergedPullRequestRows(hostLists, preferred)
  // Each open pull request's place in its stack, found within its own repository's list.
  const stackPlace = new Map(repositories.flatMap((repo) => [...stackPlaces(repo.pullRequests)]))

  // A pull request opened from a link shows once the list that holds it has arrived.
  const listsArrived = lists.length > 0 && lists.every(({ query }) => !query.isLoading)
  const wantedKey = wanted ? pullRequestLinkKey(wanted.url) : null
  const wantedRow = wantedKey ? allRows.find((row) => pullRequestLinkKey(row.pr.url) === wantedKey) : undefined
  useEffect(() => {
    if (!wanted) return
    if (wanted.closed && state !== 'closed') return setState('closed')
    // Lists that arrived without it will not gain it later; holding on would select it at some unrelated moment.
    if (!wantedRow) return listsArrived ? setWanted(null) : undefined
    setRepoKey(ALL)
    setSelected(wantedRow)
    setAsking(wanted.askReviewers ? wantedRow.pr.url : null)
    setWanted(null)
  }, [wanted, wantedRow, state, listsArrived])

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
  const identityNames = identityChoices(identitySnapshots)
  const shownIdentity = identityNames.includes(identity) ? identity : ALL
  // A repository in no project was found through an account rather than a project, so it shows under every identity.
  const inIdentity = (entry: { host: string; projectId: string; outside?: boolean }) =>
    shownIdentity === ALL ||
    !!entry.outside ||
    threadIdentity(identitySnapshots[identityHosts.indexOf(entry.host)] ?? null, entry.projectId) === shownIdentity
  // The repository picker also narrows to one service: a value of `service:<id>`.
  const inScope = (entry: {
    host: string
    projectId: string
    outside?: boolean
    projectName: string
    repoName: string
    service?: ForgeService
  }) =>
    inIdentity(entry) &&
    (repoKey === ALL ||
      (repoKey.startsWith(SERVICE)
        ? (entry.service ?? 'github') === repoKey.slice(SERVICE.length)
        : pullRequestRepoKey(entry) === repoKey))
  const scoped = allRows.filter((row) => inScope(row) && matchesPullRequestRow(row, search))
  const stateRows = scoped.filter((row) =>
    state === 'closed'
      ? row.pr.state !== 'open'
      : row.pr.state === 'open' && inPullRequestFilter(row, openFilter) && (!prefs.hideDrafts || !row.pr.draft),
  )
  const sorted = sortPullRequestRows(stateRows, prefs.sort)
  const groups = groupPullRequestRows(sorted, prefs.grouping, state === 'closed', attention.ctx)
  // Visible rows in the order drawn, which the arrow keys follow (collapsed groups are skipped).
  const rows = groups.flatMap((entry) => (entry.kind !== 'all' && collapsed.has(entry.key) ? [] : entry.rows))
  const attention = repositories.filter((repo) => inScope(repo) && needsAccess(repo))
  const reachable = repositories.filter((repo) => repo.availability === 'ready' && !repo.error)
  const loading = lists.some(({ query }) => query.isLoading)
  const fetching = lists.some(({ query }) => query.isFetching)
  const settled = (lists.some(({ query }) => query.isSuccess) || rows.length > 0) && !loading
  const load = useLoadState({ hasData: rows.length > 0, loading })
  // A host that is offline or could not answer has a notice above the list; the other hosts' pull requests still show.
  const unreachable = lists.filter(({ host, query }) => host.status !== 'connected' || query.isError)
  const updatedAt = Math.max(0, ...lists.map(({ query }) => query.dataUpdatedAt))
  const openMerged = mergedPullRequestRows(
    open.map(({ host }, index) => ({ host: host.id, repositories: openPages.repositories[index] ?? [] })),
    preferred,
  ).filter((row) => row.pr.state === 'open')
  const listState = state === 'closed' ? 'closed' : 'open'
  const inScopeRepos = repositories.filter(inScope)
  const moreToLoad = hasMorePullRequests(inScopeRepos, listState)
  const cappedNotes = cappedPullRequestLists(inScopeRepos, listState).map(({ repoName, count }) =>
    t('Showing the first {0} pull requests of {1}', { '0': String(count), '1': repoName }),
  )
  const openCount = openMerged.length
  // The repository chosen in the filter, as one of its rows, to mute it by.
  const mutedRow = repoKey === ALL ? undefined : openMerged.find((row) => pullRequestRepoKey(row) === repoKey)
  const repoMuted = !!attention.ctx.mutedRepos?.has(repoKey)
  const needsYouCount = openMerged.filter((row) => pullRequestAttention(row, attention.ctx).counted).length
  const needsYouInScope = scoped.filter(
    (row) => row.pr.state === 'open' && pullRequestAttention(row, attention.ctx).counted,
  ).length
  const customized = isCustomizedPullRequestListPrefs(prefs)
  const hasFilters =
    !!search.trim() || repoKey !== ALL || (state === 'open' && (openFilter !== 'open' || prefs.hideDrafts))
  const clearFilters = () => {
    setSearch('')
    setRepoKey(ALL)
    setOpenFilter('open')
    if (prefs.hideDrafts) updatePrefs({ hideDrafts: false })
  }

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all(lists.filter(({ host }) => host.status === 'connected').map(({ refresh }) => refresh()))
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

  const services = [...new Set(repositories.map((repo) => repo.service ?? 'github'))]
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
    const state = pullRequestStateOf(pr, {}, entry.stage)
    const elsewhere = entry.sources.slice(1).map((source) => hostName(source.host))
    const waiting = pullRequestWaitingDetail(entry.stage, pr.waiting, t)
    return (
      <Row
        key={pr.url}
        data-pr-url={pr.url}
        tooltip={[
          pr.title,
          pr.author,
          // Why it is counted, or why it no longer is.
          pr.state === 'open' ? t(pullRequestAttention(entry, attention.ctx).reason) : '',
          waiting ?? '',
          thread ? t('In {0}', { '0': thread.title }) : '',
          pr.labels?.join(', ') ?? '',
        ]
          .filter(Boolean)
          .join(' · ')}
        lead={<PullRequestIcon pr={pr} size={15} />}
        lines={2}
        title={<span className={cn(pr.draft && 'text-muted-foreground')}>{pr.title}</span>}
        reason={
          <span className="flex min-w-0 items-center gap-1.5">
            <BrandIcon brand={forgeBrand(entry.service)} size={12} className="flex-none" />
            <span className="flex-none text-(--text-3)" title={`${FORGE_NAMES[entry.service]} · ${repoLabel(entry)}`}>
              {entry.repoName} {pullRequestRef(entry.service, pr.number)}
            </span>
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
              <span className="inline-flex flex-none items-center gap-1 text-(--text-3)">
                <span aria-hidden="true">·</span>
                <CommentAvatar name={pr.author} url={pr.authorAvatarUrl} size={14} />
                <span>{pr.author}</span>
              </span>
            )}
            {/* Open review threads beside where it lives, as one more fact about it, not a column of their own. */}
            {!!pr.openThreads && (
              <span
                className="inline-flex flex-none items-center gap-0.5 text-(--text-3) tabular-nums"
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
                <MessagesSquare size={11} className="ml-0.5" aria-hidden="true" />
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
              /* Its size, in a column of its own so a list of them scans down one column. */
              <span
                className="min-w-16 flex-none whitespace-nowrap text-right font-mono text-caption tabular-nums opacity-70"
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
          </>
        }
        // Where it stands just before its time: its lifecycle, its most urgent other badge and "+N", the same badges its
        // detail header shows in full, so a list scans down one column of states.
        meta={
          <span className="inline-flex items-center gap-2">
            <ListStateBadges state={state} title={waiting ?? undefined} />
            <span className="inline-block min-w-7 text-right tabular-nums">{timeAgo(pullRequestRowTime(pr))}</span>
          </span>
        }
        selected={selected?.pr.url === pr.url}
        onClick={() => {
          setAsking(null)
          setSelected(entry)
          attention.markSeen(entry)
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
    attention.markSeen(next)
    listRef.current?.querySelector<HTMLElement>(`[data-pr-url="${CSS.escape(next.pr.url)}"]`)?.focus()
  }
  // `/` searches and `r` refreshes from anywhere on the page when focus is not typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const node = root.current
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (!node?.isConnected || !node.getClientRects().length || typing(event.target)) return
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
    ...uniqueRepos.map((repo) => ({
      value: pullRequestRepoKey(repo),
      label: services.length > 1 ? `${repoLabel(repo)} · ${FORGE_NAMES[repo.service ?? 'github']}` : repoLabel(repo),
    })),
  ]

  const empty = settled && !rows.length && (
    <Empty className={PAGE_EMPTY_CLASS}>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <GitPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          {!reachable.length && !attention.length
            ? t('No repositories with a hosting service')
            : hasFilters
              ? t('No pull requests match these filters')
              : state === 'closed'
                ? t('No merged or closed pull requests')
                : t('No open pull requests')}
        </EmptyTitle>
        <EmptyDescription>
          {!reachable.length && !attention.length
            ? t('Publish a project to GitHub, GitLab, Bitbucket or Azure DevOps to see its pull requests here.')
            : t('Try another repository or search.')}
        </EmptyDescription>
      </EmptyHeader>
      {hasFilters && (
        <EmptyContent>
          <Button variant="secondary" size="sm" onClick={clearFilters}>
            {t('Clear filters')}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  )

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {rowContext.menu}
      <PageHeader
        title={
          <>
            <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold">
              <GitPullRequest size={16} className="text-muted-foreground" aria-hidden="true" />
              {t('Pull requests')}
            </h1>
          </>
        }
        tabs={
          <PageTabs
            label={t('Show')}
            value={state}
            onChange={(next) => {
              setState(next)
              setSelected(null)
            }}
            tabs={[
              {
                value: 'open',
                label: t('Open'),
                badge: needsYouCount || undefined,
                count: openCount,
              },
              { value: 'closed', label: t('Merged and closed') },
            ]}
          />
        }
        actions={
          <>
            <PullRequestViewsMenu
              hostId={activeHost}
              current={{
                filter: state === 'closed' ? 'closed' : openFilter,
                repo: repoKey,
                search,
                sort: prefs.sort,
                grouping: prefs.grouping,
                hideDrafts: prefs.hideDrafts,
              }}
              onApply={(view) => {
                setState(view.filter === 'closed' ? 'closed' : 'open')
                if (view.filter !== 'closed') setOpenFilter(view.filter)
                setRepoKey(view.repo)
                setSearch(view.search)
                updatePrefs({ sort: view.sort, grouping: view.grouping, hideDrafts: view.hideDrafts })
                setSelected(null)
              }}
            />
            {updatedAt > 0 && (
              <span className="truncate text-caption text-(--text-3)" title={new Date(updatedAt).toLocaleString()}>
                {t('Updated {0}', { '0': timeAgo(updatedAt) })}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('Refresh pull requests')}
              title={`${t('Refresh')} (r)`}
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw
                size={14}
                className={cn((refreshing || fetching) && 'animate-spin motion-reduce:animate-none')}
              />
            </Button>
          </>
        }
      />
      <ListDetail
        label={t('Pull requests')}
        onClose={() => setSelected(null)}
        list={
          <>
            {/* Nothing to search until a repository has a hosting service. */}
            {(reachable.length > 0 || attention.length > 0) && (
              <div className="flex h-11 flex-none items-center gap-1.5 border-b border-(--line) pr-3 pl-5">
                <div ref={searchRef} className="min-w-0 flex-1">
                  <SearchField
                    value={search}
                    onChange={setSearch}
                    label={t('Search pull requests')}
                    placeholder={t('Search title, author, branch or repository')}
                    size="sm"
                    shortcut="/"
                  />
                </div>
                {state === 'open' && (
                  <div className="flex flex-none items-center">
                    <ChipMenu
                      label={t('Filter')}
                      value={openFilter}
                      className={cn(openFilter !== 'open' && CHOSEN)}
                      options={PULL_REQUEST_OPEN_FILTERS.map((entry) => ({
                        value: entry,
                        label:
                          entry === 'needs-you' && needsYouInScope > 0
                            ? `${t(PULL_REQUEST_FILTER_LABEL[entry])} (${needsYouInScope})`
                            : t(PULL_REQUEST_FILTER_LABEL[entry]),
                      }))}
                      onChange={(value) => {
                        setOpenFilter(value as PullRequestOpenFilter)
                        setSelected(null)
                      }}
                    />
                    {openFilter !== 'open' && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="-ml-1 flex-none text-muted-foreground"
                        aria-label={t('Clear {0} filter', { '0': t('Filter') })}
                        onClick={() => {
                          setOpenFilter('open')
                          setSelected(null)
                        }}
                      >
                        <X size={12} />
                      </Button>
                    )}
                  </div>
                )}
                {identityNames.length > 0 && (
                  <div className="flex flex-none items-center">
                    <Combobox
                      bare
                      label={t('Identity')}
                      value={shownIdentity}
                      options={[
                        { value: ALL, label: t('All identities') },
                        ...identityNames.map((name) => ({ value: name, label: name })),
                      ]}
                      className={cn(CHIP_CLASS, 'max-w-32', shownIdentity !== ALL && CHOSEN)}
                      onChange={(value) => {
                        setIdentity(value)
                        setSelected(null)
                      }}
                    />
                    {shownIdentity !== ALL && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="-ml-1 flex-none text-muted-foreground"
                        aria-label={t('Clear identity filter')}
                        onClick={() => {
                          setIdentity(ALL)
                          setSelected(null)
                        }}
                      >
                        <X size={12} />
                      </Button>
                    )}
                  </div>
                )}
                {uniqueRepos.length > 1 && (
                  <div className="flex flex-none items-center">
                    <Combobox
                      bare
                      label={t('Repository')}
                      searchPlaceholder={t('Search repositories')}
                      value={repoKey}
                      options={repoOptions}
                      className={cn(CHIP_CLASS, selected ? 'max-w-32' : 'max-w-44', repoKey !== ALL && CHOSEN)}
                      onChange={(value) => {
                        setRepoKey(value)
                        setSelected(null)
                      }}
                    />
                    {repoKey !== ALL && !repoKey.startsWith(SERVICE) && mutedRow && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className={cn('-ml-1 flex-none text-muted-foreground', repoMuted && 'text-foreground')}
                        aria-pressed={repoMuted}
                        aria-label={repoMuted ? t('Unmute repository') : t('Mute repository')}
                        title={
                          repoMuted
                            ? t('Muted: its pull requests are not counted. Click to count them again.')
                            : t('Mute: stop counting and alerting for this repository')
                        }
                        onClick={() => attention.setMuted(mutedRow, !repoMuted)}
                      >
                        {repoMuted ? <BellOff size={12} /> : <Bell size={12} />}
                      </Button>
                    )}
                    {repoKey !== ALL && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="-ml-1 flex-none text-muted-foreground"
                        aria-label={t('Clear repository filter')}
                        onClick={() => {
                          setRepoKey(ALL)
                          setSelected(null)
                        }}
                      >
                        <X size={12} />
                      </Button>
                    )}
                  </div>
                )}
                <CustomizePullRequests
                  prefs={prefs}
                  showHideDrafts={state === 'open'}
                  compact={!!selected}
                  customized={customized}
                  onChange={updatePrefs}
                  onReset={() => updatePrefs(DEFAULT_PULL_REQUEST_LIST_PREFS)}
                />
              </div>
            )}
            <div ref={listRef} className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pt-1 pb-3" onKeyDown={move}>
              <div className="flex flex-col gap-1 pt-2">
                <RepositoryAccessNotices
                  repos={attention}
                  hosts={unreachable.map(({ host, query }) => ({
                    host,
                    error: host.status === 'connected' ? errorText(query.error) : null,
                    onRetry: () => void query.refetch(),
                  }))}
                  hostName={hostName}
                  manyHosts={manyHosts}
                  onRetry={() => void refresh()}
                  retrying={refreshing}
                />
              </div>
              {load.state === 'first-load' && <LoadingLine />}
              {groups.map((entry) => {
                if (entry.kind === 'all') {
                  return (
                    <div key={entry.key} className="flex flex-col pt-2">
                      {entry.rows.map(row)}
                    </div>
                  )
                }
                const Icon = entry.kind === 'repo' ? FolderGit2 : GROUP_ICONS[entry.kind]
                const label = entry.kind === 'repo' ? entry.label : t(entry.label)
                const isOpen = !collapsed.has(entry.key)
                const sectionId = `pr-group-${entry.key}`
                return (
                  <section key={entry.key} aria-label={label} className="flex flex-col">
                    <SectionHead
                      title={label}
                      icon={Icon}
                      count={entry.rows.length}
                      open={isOpen}
                      onToggle={() => toggleGroup(entry.key)}
                      controls={sectionId}
                    />
                    {isOpen && (
                      <div id={sectionId} className="flex flex-col">
                        {entry.rows.map(row)}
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
                place={
                  <PullRequestHost
                    row={selected}
                    name={hostName}
                    where={onHost}
                    connected={connected}
                    onChange={(source) => setSelected({ ...selected, ...source })}
                  />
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
          <Button
            variant="ghost"
            size="sm"
            aria-label={t('Customize list')}
            title={t('Customize list')}
            className={cn(CHIP_CLASS, compact && 'px-2', customized && CHOSEN)}
          >
            <SlidersHorizontal size={12} aria-hidden="true" />
            {!compact && <span>{t('Customize')}</span>}
          </Button>
        }
      />
      <PopoverContent align="end" sideOffset={6} className="w-60 gap-3 p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-control font-semibold text-foreground">{t('Customize')}</span>
          {customized && (
            <Button variant="ghost" size="xs" className="h-6 px-1.5 text-caption" onClick={onReset}>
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
            <label className="flex cursor-pointer items-center gap-2 px-1 text-caption text-foreground">
              <Checkbox
                checked={prefs.hideDrafts}
                onCheckedChange={(checked) => onChange({ hideDrafts: checked === true })}
              />
              {t('Hide drafts')}
            </label>
          )}
          <label className="flex cursor-pointer items-center gap-2 px-1 text-caption text-foreground">
            <Checkbox
              checked={prefs.showAuthor}
              onCheckedChange={(checked) => onChange({ showAuthor: checked === true })}
            />
            {t('Author')}
          </label>
          <label className="flex cursor-pointer items-center gap-2 px-1 text-caption text-foreground">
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
  where,
  connected,
  onChange,
}: {
  row: MergedPullRequestRow
  name: (host: string) => string
  where: (host: string) => string
  connected: (host: string) => boolean
  onChange: (source: MergedPullRequestRow['sources'][number]) => void
}) {
  const choices = row.sources.filter(
    (source) => !source.outside && (source.host === row.host || connected(source.host)),
  )
  if (choices.length < 2)
    return (
      <span className={cn(CHIP_CLASS, 'max-w-[220px] bg-hover shadow-none hover:bg-hover')}>
        <DeviceIcon name={name(row.host)} size={12} />
        <span className="truncate">{where(row.host)}</span>
      </span>
    )
  return (
    <Dropdown
      label={t('Host for this pull request')}
      title={t('Its thread and checkout are on this host')}
      icon={<DeviceIcon name={name(row.host)} size={13} />}
      value={row.host}
      options={choices.map((source) => ({ value: source.host, label: where(source.host) }))}
      onChange={(host) => {
        const source = choices.find((entry) => entry.host === host)
        if (source) onChange(source)
      }}
      className={cn(CHIP_CLASS, 'max-w-[220px] min-h-6 bg-hover shadow-none')}
    />
  )
}

/** A diff's line count as a short column entry: whole below ten thousand, then in thousands (42k), as GitHub's lists do. */
export function lineCount(lines: number): string {
  return lines < 10_000 ? String(lines) : `${Math.round(lines / 1000)}k`
}
