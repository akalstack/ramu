import { pullRequestLinkKey } from '@ramu/shared/browserLinks'
import { StatusGlyph } from '@/components/status-glyph'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { keptPullRequestRead } from './keptPullRequests'
import { useQueries } from '@tanstack/react-query'
import { Clock, Eye, GitPullRequest, MessageSquare, RefreshCw, User, type LucideIcon } from '@/icons'
import { Button } from '@/components/desktop-button'
import { ListDetail } from '@/components/list-detail'
import { SearchField } from '@/components/search-field'
import { Row } from '@/components/list-row'
import { PageHeader } from '@/components/page-header'
import { ChipMenu } from '@/components/chip-menu'
import { CHIP_CLASS } from '@/components/button-classes'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { ContentSkeleton } from '@/components/content-skeleton'
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import type { ForgeService, PullRequestSummary, RepositoryPullRequests } from '@ramu/shared/types'
import {
  PULL_REQUEST_GROUPS,
  PULL_REQUEST_GROUP_LABEL,
  pullRequestGroupOf,
  matchesPullRequestRow,
  mergedPullRequestRows,
  FORGE_NAMES,
  pullRequestRef,
  pullRequestRepoKey,
  sortPullRequestRows,
  type MergedPullRequestRow,
  type PullRequestListGroup,
  type PullRequestRow,
  type PullRequestSort,
  pullRequestWaitingDetail,
  reviewedByYou,
} from '@ramu/shared/pullRequests'
import { cn } from 'cn'
import { t, useLanguage } from '../i18n'
import { Dropdown, timeAgo } from '../Menu'
import { Combobox } from '@/components/combobox'
import { ipcQueryKeyOn } from '../dataQueries'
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
import { PullRequestIcon, StageWord } from './PullRequestIcon'
import { PullRequestView } from './PullRequestView'

const ALL = ''
const SERVICE = 'service:'
const SORT_KEY = 'ramu.pull-requests-sort'
const GROUP_ICONS: Record<PullRequestListGroup, LucideIcon> = {
  review: Eye,
  yours: User,
  waiting: Clock,
}

/** The order last chosen on this device; storage may be unavailable, which leaves the default. */
function savedSort(): PullRequestSort {
  try {
    return localStorage.getItem(SORT_KEY) === 'readiness' ? 'readiness' : 'updated'
  } catch {
    return 'updated'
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
      refetchInterval: () => (document.hasFocus() ? 120_000 : false),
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
 * The open pull requests on the listed hosts the window reaches, one row each, from the same reads the Pull requests
 * page makes, for the rail's count: it adds no reads of its own, and counts nothing from a host's last known list while
 * that host is offline, as Needs you's count does not.
 */
export function useOpenPullRequestRows(): MergedPullRequestRow[] {
  const lists = useHostsPullRequests(false).filter(
    ({ host }) => host.status === 'connected' || host.status === 'connecting',
  )
  return mergedPullRequestRows(lists.map(({ host, query }) => ({ host: host.id, repositories: query.data ?? [] })))
}

function ChecksMark({ checks }: { checks: PullRequestSummary['checks'] }) {
  if (checks === 'failure') return <StatusGlyph status="failed" size={12} label={t('Checks failing')} />
  if (checks === 'pending') return <StatusGlyph status="running" size={12} label={t('Checks running')} />
  if (checks === 'success') return <StatusGlyph status="done" size={12} label={t('Checks passed')} />
  return null
}

const repoLabel = (row: Pick<PullRequestRow, 'projectName' | 'repoName'>) =>
  row.projectName === row.repoName ? row.repoName : `${row.projectName} / ${row.repoName}`

/** Where focus is typing, so the page's single keys (/ and Enter) leave it alone. */
const typing = (target: EventTarget | null) =>
  target instanceof Element &&
  !!target.closest(
    'input, textarea, select, [contenteditable=""], [contenteditable="true"], [role="dialog"], [role="menu"], .monaco-editor, .xterm',
  )

/**
 * Every pull request across the listed hosts' projects in one list, as GitHub's own page shows them across
 * repositories, with what only Ramu knows: the thread working on each one, replies an agent drafted, and the next step
 * that is yours. Open ones are grouped Needs your review, Yours and Waiting on others, one row each ending on its stage
 * in a word. A pull request whose repository several hosts have shows once. Choosing one shows it in full beside the
 * list, read from and acted on at the host it is on.
 */
export function PullRequestsPage() {
  useLanguage()
  const { activeHost, select } = useHostSelection()
  // The list shows open pull requests by what they need, or the merged and closed ones newest first.
  const [state, setState] = useState<'open' | 'closed'>('open')
  // `pending` holds a host's repository until that host's list arrives and gives it a key.
  const [repoKey, setRepoKey] = useState<string>(ALL)
  const [pending, setPending] = useState<RepoTarget | null>(() => pendingRepo)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<MergedPullRequestRow | null>(null)
  const [wanted, setWanted] = useState<WantedPull | null>(() => pendingPull)
  // The pull request whose view opens on its reviewers, once.
  const [asking, setAsking] = useState<string | null>(null)
  const [sort, setSort] = useState<PullRequestSort>(savedSort)
  const [refreshing, setRefreshing] = useState(false)
  const open = useHostsPullRequests(false)
  const closed = useHostsPullRequests(true, state === 'closed')
  const lists = state === 'closed' ? closed : open
  const hosts = lists.map((entry) => entry.host)
  const manyHosts = hosts.length > 1
  const hostName = (id: string) => hosts.find((host) => host.id === id)?.name ?? ''
  /** Where a pull request is worked on, in words: this computer by that name, any other host by its own. */
  const onHost = (id: string) =>
    id === ownHostId() ? t('On this computer') : t('On {0}', { '0': hostName(id) || t('another host') })
  const connected = (id: string) => hosts.some((host) => host.id === id && host.status === 'connected')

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

  const hostLists = lists.map(({ host, query }) => ({ host: host.id, repositories: query.data ?? [] }))
  // Each host's repositories, labelled with the host when the page lists several.
  const repositories: (RepositoryPullRequests & { host: string })[] = hostLists.flatMap(({ host, repositories }) =>
    repositories.map((repo) => ({ ...repo, host })),
  )
  const preferred = [activeHost, ownHostId()]
  const allRows = mergedPullRequestRows(hostLists, preferred)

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

  // The repository picker also narrows to one service: a value of `service:<id>`.
  const inScope = (entry: { projectName: string; repoName: string; service?: ForgeService }) =>
    repoKey === ALL ||
    (repoKey.startsWith(SERVICE)
      ? (entry.service ?? 'github') === repoKey.slice(SERVICE.length)
      : pullRequestRepoKey(entry) === repoKey)
  const scoped = allRows.filter((row) => inScope(row) && matchesPullRequestRow(row, search))
  const sorted = sortPullRequestRows(
    scoped.filter((row) => (state === 'closed' ? row.pr.state !== 'open' : row.pr.state === 'open')),
    sort,
  )
  const groups =
    state === 'closed'
      ? []
      : PULL_REQUEST_GROUPS.map((group) => ({
          group,
          rows: sorted.filter((row) => pullRequestGroupOf(row) === group),
        })).filter((entry) => entry.rows.length > 0)
  // The order the list draws them in, which the arrow keys follow.
  const rows = state === 'closed' ? sorted : groups.flatMap((entry) => entry.rows)
  const attention = repositories.filter((repo) => inScope(repo) && needsAccess(repo))
  const reachable = repositories.filter((repo) => repo.availability === 'ready' && !repo.error)
  const loading = lists.some(({ query }) => query.isLoading)
  const fetching = lists.some(({ query }) => query.isFetching)
  const settled = lists.some(({ query }) => query.isSuccess) && !loading
  // A host that is offline or could not answer has a notice above the list; the other hosts' pull requests still show.
  const unreachable = lists.filter(({ host, query }) => host.status !== 'connected' || query.isError)
  const updatedAt = Math.max(0, ...lists.map(({ query }) => query.dataUpdatedAt))
  const openCount = open.reduce(
    (total, { query }) =>
      total +
      (query.data ?? []).reduce(
        (count, repo) => count + repo.pullRequests.filter((pr) => pr.state === 'open').length,
        0,
      ),
    0,
  )

  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all(lists.filter(({ host }) => host.status === 'connected').map(({ refresh }) => refresh()))
    } finally {
      setRefreshing(false)
    }
  }

  /** Opens the thread working on a pull request, on the host it is on; false when no thread works on it. */
  const openThread = (entry: MergedPullRequestRow) => {
    const thread = entry.threads.at(-1)
    if (!thread) return false
    select(entry.host, { kind: 'task', taskId: thread.taskId })
    return true
  }

  const row = (entry: MergedPullRequestRow) => {
    const { pr } = entry
    const thread = entry.threads.at(-1)
    const group = pullRequestGroupOf(entry)
    const elsewhere = entry.sources.slice(1).map((source) => hostName(source.host))
    // The stage already says when checks are failing or running; the mark adds it only when the stage is about something else.
    const checksAside =
      entry.stage !== 'checks-failing' &&
      entry.stage !== 'checks-pending' &&
      (pr.checks === 'failure' || pr.checks === 'pending')
    const waiting = pullRequestWaitingDetail(entry.stage, pr.waiting, t)
    const stageWord = (
      <StageWord
        stage={entry.stage}
        reviewed={reviewedByYou(pr, entry.stage)}
        asked={pr.group === 'review'}
        yours={group === 'review' || group === 'yours'}
        title={waiting ?? undefined}
      />
    )
    return (
      <Row
        key={pr.url}
        data-pr-url={pr.url}
        tooltip={[pr.title, pr.author, thread ? t('In {0}', { '0': thread.title }) : '', pr.labels?.join(', ') ?? '']
          .filter(Boolean)
          .join(' · ')}
        lead={<PullRequestIcon pr={pr} size={15} />}
        // A narrow list cannot hold the title, the reference and the stage on one line, so the row takes two: the
        // title alone, then the reference and where it stands, with the diff and the time still at the end.
        className="@max-[640px]/prs:h-12 @max-[640px]/prs:min-h-12"
        title={
          <span className="flex min-w-0 items-baseline gap-2 @max-[640px]/prs:flex-col @max-[640px]/prs:items-stretch @max-[640px]/prs:gap-0.5">
            <span className={cn('min-w-[min(14ch,100%)] truncate', pr.draft && 'text-muted-foreground')}>
              {pr.title}
            </span>
            <span className="flex min-w-0 shrink-[4] items-baseline gap-1.5 text-caption">
              <span
                className="min-w-0 truncate text-(--text-3)"
                title={`${FORGE_NAMES[entry.service]} · ${repoLabel(entry)}`}
              >
                {entry.repoName} {pullRequestRef(entry.service, pr.number)}
              </span>
              <span className="hidden flex-none @max-[640px]/prs:inline-flex">{stageWord}</span>
            </span>
          </span>
        }
        aside={
          <>
            {checksAside && <ChecksMark checks={pr.checks} />}
            {!!pr.openThreads && (
              <span className="inline-flex items-center gap-0.5 tabular-nums" title={t('Open review threads')}>
                <MessageSquare size={12} aria-hidden="true" />
                {pr.openThreads}
              </span>
            )}
            {/* Where it stands, always at the row's end so a list of them scans down one column. */}
            <span className="inline-flex @max-[640px]/prs:hidden">{stageWord}</span>
            <span
              className="min-w-16 flex-none whitespace-nowrap text-right font-mono text-[length:11.5px] tabular-nums"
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
            <span
              className="inline-flex w-3.5 justify-center @max-[640px]/prs:hidden"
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
        meta={<span className="inline-block min-w-7 text-right">{timeAgo(pr.updatedAt)}</span>}
        selected={selected?.pr.url === pr.url}
        onClick={() => {
          setAsking(null)
          setSelected(entry)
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
  // `/` searches from anywhere on the page, as the hint at the list's foot says.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const node = root.current
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      if (!node?.isConnected || !node.getClientRects().length || typing(event.target)) return
      event.preventDefault()
      searchRef.current?.querySelector('input')?.focus()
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

  const services = [...new Set(repositories.map((repo) => repo.service ?? 'github'))]
  // One option per repository, however many hosts have it.
  const uniqueRepos = [...new Map(repositories.map((repo) => [pullRequestRepoKey(repo), repo])).values()]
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
    <Empty className="py-12">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <GitPullRequest />
        </EmptyMedia>
        <EmptyTitle>
          {!reachable.length && !attention.length
            ? t('No repositories with a hosting service')
            : search
              ? t('No pull requests match')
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
    </Empty>
  )

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold">
              <GitPullRequest size={16} className="text-muted-foreground" aria-hidden="true" />
              {t('Pull requests')}
            </h1>
            <SegmentedControl
              aria-label={t('Show')}
              className="ml-2 flex-none"
              value={[state]}
              onValueChange={(values) => {
                const next = values[0]
                if (next !== 'open' && next !== 'closed') return
                setState(next)
                setSelected(null)
              }}
            >
              <SegmentedItem value="open">
                {t('Open')}
                {openCount > 0 && <span className="text-micro text-(--text-3) tabular-nums">{openCount}</span>}
              </SegmentedItem>
              <SegmentedItem value="closed">{t('Merged and closed')}</SegmentedItem>
            </SegmentedControl>
          </>
        }
        actions={
          <>
            {updatedAt > 0 && (
              <span className="truncate text-caption text-(--text-3)" title={new Date(updatedAt).toLocaleString()}>
                {t('Updated {0}', { '0': timeAgo(updatedAt) })}
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('Refresh pull requests')}
              title={t('Refresh')}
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
                  />
                </div>
                {uniqueRepos.length > 1 && (
                  <Combobox
                    bare
                    label={t('Repository')}
                    searchPlaceholder={t('Search repositories')}
                    value={repoKey}
                    options={repoOptions}
                    className={cn(CHIP_CLASS, 'max-w-44')}
                    onChange={(value) => {
                      setRepoKey(value)
                      setSelected(null)
                    }}
                  />
                )}
                <ChipMenu
                  label={t('Sort')}
                  value={sort}
                  options={[
                    { value: 'updated', label: t('Recently updated') },
                    { value: 'readiness', label: t('Closest to merging') },
                  ]}
                  onChange={(value) => {
                    const next = value === 'readiness' ? 'readiness' : 'updated'
                    setSort(next)
                    try {
                      localStorage.setItem(SORT_KEY, next)
                    } catch {
                      // The choice still applies until the page closes.
                    }
                  }}
                />
              </div>
            )}
            <div ref={listRef} className="@container/prs min-h-0 flex-1 overflow-auto px-3 pt-1 pb-3" onKeyDown={move}>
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
              {loading && !rows.length && <ContentSkeleton />}
              {state === 'closed' ? (
                <div className="flex flex-col pt-2">{rows.map(row)}</div>
              ) : (
                groups.map(({ group, rows: grouped }) => {
                  const Icon = GROUP_ICONS[group]
                  return (
                    <section key={group} aria-label={t(PULL_REQUEST_GROUP_LABEL[group])} className="flex flex-col">
                      <h2 className="m-0 flex h-8 items-center gap-1.5 px-2 pt-2 text-caption font-medium text-muted-foreground">
                        <Icon size={13} className="text-(--text-3)" aria-hidden="true" />
                        {t(PULL_REQUEST_GROUP_LABEL[group])}
                        <span className="font-normal text-(--text-3) tabular-nums">{grouped.length}</span>
                      </h2>
                      {grouped.map(row)}
                    </section>
                  )
                })
              )}
              {empty}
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
                  <ContentSkeleton />
                </div>
              }
            >
              <PullRequestView
                askReviewers={asking === selected.pr.url}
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
