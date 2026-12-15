import { ListDetail } from '@/components/list-detail'
import { useEffect, useRef, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import {
  issueProgress,
  issuesByOwner,
  ISSUE_PAGE_MAX,
  issueListLimit,
  issueSearchTerm,
  issueSearchUnsupported,
  ISSUE_SEARCH_DEBOUNCE,
  mergedIssueRows,
  searchedIssueRows,
  type IssueList,
  type IssueRow,
  type IssueState,
  type TrackedIssue,
} from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import type { Computer } from '@ramu/shared/types'
import { CircleDot, ExternalLink, RefreshCw, SquarePen, UserRound, UsersRound } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { BrandIcon } from '@/components/brand-icon'
import { LoadingLine } from '@/components/loading-line'
import { LoadMoreRow } from '@/components/load-more-row'
import { useLoadState } from '../lib/useLoadState'
import { Row } from '@/components/list-row'
import { PageTabs } from '@/components/page-tabs'
import { PageHeader } from '@/components/page-header'
import { SearchField } from '@/components/search-field'
import { ChipMenu } from '@/components/chip-menu'
import { SplitButton } from '@/components/split-button'
import { StatusGlyph } from '@/components/status-glyph'
import { DeviceIcon } from '@/components/device-icon'
import { Combobox } from '@/components/combobox'
import { CHIP_CLASS } from '@/components/button-classes'
import { t, useLanguage } from '../i18n'
import { timeAgo, type MenuEntry } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { showPullRequest, useOpenPullRequestRows } from '../git/PullRequestsPage'
import { pullRequestStageBadge, pullRequestStateOf, type PullRequestState } from '@ramu/shared/pullRequestState'
import { PullRequestIcon, StateWord } from '../git/PullRequestIcon'
import { keptPullRequestRead } from '../git/keptPullRequests'
import { useHostThreads, type HostThreads } from './hostThreads'
import { newThreadFromIssue } from '../NewThread'
import { addConnector } from '../connectors/openToolSettings'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { identityChoices, threadIdentity } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'

const ALL = ''
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
/** Issues each host sends; the list is one page, filtered here. */
const LIMIT = 200

/**
 * Every connected host's issues for one state; `refresh` skips the host's short cache once. Load more asks each host
 * for `pages` pages at once, which the host reads its trackers further for; a refresh asks for them all again, and the
 * list shown stays until the larger one arrives.
 */
function useHostsIssues(computers: Computer[], state: IssueState | 'all', pages: number) {
  const forced = useRef(new Set<string>())
  const limit = issueListLimit(LIMIT, pages)
  const results = useQueries({
    queries: computers.map((host) => ({
      queryKey:
        pages > 1 ? ipcQueryKeyOn(host.id, 'issues.list', state, limit) : ipcQueryKeyOn(host.id, 'issues.list', state),
      queryFn: () => queryInvokerFor(host.id)('issues.list', { state, limit }, forced.current.delete(host.id)),
      placeholderData: (previous: IssueList | undefined) => previous,
      // Opens on the list this device last read, after a restart too, so the Issues tab does not vanish while reading.
      ...(pages > 1 ? {} : keptPullRequestRead(host.id, 'issues.list', state)),
      enabled: host.status === 'connected',
      staleTime: 60_000,
      refetchInterval: () => (document.hasFocus() ? 120_000 : false),
      // A host too old to list issues has no tracker to show, not an error.
      retry: false,
    })),
  })
  return computers.map((host, index) => ({
    host,
    query: results[index]!,
    refresh: () => {
      forced.current.add(host.id)
      return results[index]!.refetch()
    },
  }))
}

/**
 * The connected hosts' own search for what is typed, asked once typing pauses. A host that cannot answer (too old,
 * out of reach or failing) is searched only in the issues already loaded, and `notes` says so.
 */
function useIssueSearch(computers: Computer[], search: string, state: IssueState | 'all') {
  const wanted = issueSearchTerm(search)
  const [term, setTerm] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setTerm(wanted), ISSUE_SEARCH_DEBOUNCE)
    return () => clearTimeout(timer)
  }, [wanted])
  // What was found for other text is not shown under this one.
  const current = wanted && term === wanted ? term : ''
  const hosts = computers.filter((host) => host.status === 'connected')
  const forced = useRef(new Set<string>())
  const results = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'issues.search', current, state),
      queryFn: () => queryInvokerFor(host.id)('issues.search', current, state, forced.current.delete(host.id)),
      enabled: !!current,
      staleTime: 60_000,
      refetchOnWindowFocus: false,
      retry: false,
    })),
  })
  const answered = hosts.flatMap((host, index) => {
    const list = results[index]!.data
    return current && list ? [{ host: host.id, list }] : []
  })
  const notes = !search.trim()
    ? []
    : computers.flatMap((host) => {
        const at = hosts.indexOf(host)
        const error = at < 0 ? null : results[at]!.error
        if (at >= 0 && !(current && error)) return []
        const values = { '0': host.name }
        const why =
          at < 0
            ? t('{0} is offline.', values)
            : issueSearchUnsupported(error)
              ? t('Update Ramu on {0} to search all its issues.', values)
              : `${t('Could not search {0}.', values)} ${errorText(error)}`
        return [{ key: host.id, text: `${why} ${t('Showing matches in the issues already loaded.')}` }]
      })
  return {
    answered,
    notes,
    searching: !!wanted && (term !== wanted || results.some((query) => query.isFetching)),
    refresh: () =>
      Promise.all(
        current
          ? hosts.map((host, index) => {
              forced.current.add(host.id)
              return results[index]!.refetch()
            })
          : [],
      ),
  }
}

/**
 * Issues: every connected tracker's issues on every host, one row each grouped by tracker, listed beside the one
 * chosen, which shows what it is about, the threads and pull requests on it with their state, and Start a thread.
 */
export function IssuesPage() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const [state, setState] = useState<IssueState | 'all'>('open')
  const [tracker, setTracker] = useState(ALL)
  const [project, setProject] = useState(ALL)
  const [identity, setIdentity] = useState(ALL)
  const [refreshing, setRefreshing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  // Load more reads further for every host at once; another state starts again from its first page.
  const [pages, setPages] = useState(1)
  const lists = useHostsIssues(computers, state, pages)
  const loadingMore = pages > 1 && lists.some(({ query }) => query.isPlaceholderData && query.isFetching)
  const moreError = pages > 1 ? (lists.find(({ query }) => query.isError)?.query.error ?? null) : null
  const moreIssues = lists.some(({ query }) => query.data?.more) && issueListLimit(LIMIT, pages) < ISSUE_PAGE_MAX
  const sources = useHostThreads(computers)
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? ''
  const answered = lists.flatMap(({ host, query }) => (query.data ? [{ host: host.id, list: query.data }] : []))
  const remote = useIssueSearch(computers, search, state)
  const loaded = mergedIssueRows(answered)
  const searching = !!search.trim()
  const rows = searching ? searchedIssueRows(loaded, mergedIssueRows(remote.answered), search) : loaded
  const everyList = [...answered, ...remote.answered]
  const trackers = [
    ...new Map(everyList.flatMap(({ list }) => list.trackers.map((entry) => [entry.id, entry]))).values(),
  ]
  const trackerName = (id: string) => trackers.find((entry) => entry.id === id)?.name ?? id
  // From every row, searched out or not, so the chosen project's chip stays while nothing matches.
  const projects = [...new Set([...loaded, ...rows].flatMap((row) => (row.projectName ? [row.projectName] : [])))].sort(
    (a, b) => a.localeCompare(b),
  )
  const identityHosts = computers.map((computer) => computer.id)
  const identitySnapshots = useHostsIdentities(identityHosts)
  const identityNames = identityChoices(identitySnapshots)
  const shownIdentity = identityNames.includes(identity) ? identity : ALL
  // An issue in no project came from a tracker account rather than a project, so it shows under every identity.
  const inIdentity = (row: IssueRow) =>
    shownIdentity === ALL ||
    !row.projectId ||
    threadIdentity(identitySnapshots[identityHosts.indexOf(row.host)] ?? null, row.projectId) === shownIdentity
  const shown = rows.filter(
    (row) =>
      (tracker === ALL || row.issue.tracker === tracker) &&
      (project === ALL || row.projectName === project) &&
      inIdentity(row),
  )
  const errors = [
    ...new Map(
      everyList
        .flatMap(({ host, list }) =>
          list.errors.map((error) => ({
            key: `${host}:${error.tracker}:${error.message}`,
            text: `${trackerName(error.tracker)}: ${error.message}`,
          })),
        )
        .map((error) => [error.key, error]),
    ).values(),
  ]
  const loading = lists.some(({ query }) => query.isLoading)
  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([
        ...lists.filter(({ host }) => host.status === 'connected').map((entry) => entry.refresh()),
        remote.refresh(),
      ])
    } finally {
      setRefreshing(false)
    }
  }
  const sourceOf = (host: string) => sources.find((source) => source.host === host)
  const open = rows.find((row) => row.issue.url === selected)
  const noTracker = !loading && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear')
  const groups = issuesByOwner(shown)
  const load = useLoadState({ hasData: shown.length > 0, loading: loading || remote.searching })
  const root = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  // `/` searches from anywhere on the page when focus is not typing, as on Pull requests.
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

  const row = (entry: IssueRow) => {
    const progress = issueProgress(entry.issue)
    return (
      <Row
        key={entry.issue.url}
        lead={
          <CircleDot
            size={14}
            className={entry.issue.state === 'open' ? 'text-ok' : 'text-(--text-3)'}
            aria-label={entry.issue.state === 'open' ? t('Open') : t('Closed')}
          />
        }
        lines={2}
        title={entry.issue.title}
        // The second line reads left to right, the key, where it stands and its project, with only the host mark at
        // the end under the time, so nothing floats in columns between them.
        reason={
          <span className="flex min-w-0 items-center gap-1.5">
            <TrackerMark tracker={entry.issue.tracker} />
            <span className="flex-none text-(--text-3) tabular-nums" title={trackerName(entry.issue.tracker)}>
              {entry.issue.key}
            </span>
            <span aria-hidden="true">·</span>
            <ProgressRing progress={progress} />
            <span className="flex-none">{entry.issue.status}</span>
            {entry.projectName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate">{entry.projectName}</span>
              </>
            )}
          </span>
        }
        aside={
          <span className="inline-flex w-3.5 justify-center" title={hostName(entry.host)}>
            <DeviceIcon name={hostName(entry.host)} size={13} />
          </span>
        }
        meta={
          <span className="inline-block min-w-7 text-right">
            {entry.issue.updatedAt ? timeAgo(entry.issue.updatedAt) : ''}
          </span>
        }
        selected={entry.issue.url === selected}
        onClick={() => setSelected(entry.issue.url)}
      />
    )
  }

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold">
              <CircleDot size={16} className="text-muted-foreground" aria-hidden="true" />
              {t('Issues')}
            </h1>
          </>
        }
        tabs={
          <PageTabs
            label={t('State')}
            value={state}
            onChange={(next) => {
              setState(next)
              setPages(1)
            }}
            tabs={[
              { value: 'open', label: t('Open') },
              { value: 'closed', label: t('Closed') },
              { value: 'all', label: t('All') },
            ]}
          />
        }
        actions={
          <>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('Refresh issues')}
              title={t('Assigned to you, mentioning you or in your projects')}
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined} />
            </Button>
          </>
        }
      />
      <ListDetail
        label={t('Issues')}
        onClose={() => setSelected(null)}
        list={
          <>
            {(trackers.length > 0 || projects.length > 0 || searching) && (
              <div className="flex h-11 flex-none items-center gap-1.5 border-b border-(--line) pr-3 pl-5">
                <div ref={searchRef} className="min-w-0 flex-1">
                  <SearchField
                    value={search}
                    onChange={setSearch}
                    label={t('Search issues')}
                    placeholder={t('Search title, description or number')}
                    size="sm"
                    shortcut="/"
                  />
                </div>
                {trackers.length > 0 && (
                  <ChipMenu
                    label={t('Tracker')}
                    value={tracker}
                    onChange={setTracker}
                    options={[
                      { value: ALL, label: t('All trackers') },
                      ...trackers.map((entry) => ({ value: entry.id, label: entry.name })),
                    ]}
                  />
                )}
                {identityNames.length > 0 && (
                  <Combobox
                    bare
                    label={t('Identity')}
                    value={shownIdentity}
                    onChange={setIdentity}
                    className={cn(CHIP_CLASS, 'max-w-32')}
                    options={[
                      { value: ALL, label: t('All identities') },
                      ...identityNames.map((name) => ({ value: name, label: name })),
                    ]}
                  />
                )}
                {projects.length > 0 && (
                  <Combobox
                    bare
                    label={t('Project')}
                    searchPlaceholder={t('Search projects')}
                    value={project}
                    onChange={setProject}
                    className={cn(CHIP_CLASS, 'max-w-44')}
                    options={[
                      { value: ALL, label: t('All projects') },
                      ...projects.map((name) => ({ value: name, label: name })),
                    ]}
                  />
                )}
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto px-3 pt-1 pb-3">
              {errors.map((error) => (
                <p
                  key={error.key}
                  role="status"
                  className="m-0 mt-2 flex min-h-8 items-center gap-2 rounded-(--radius-s) bg-(--sunken) px-2.5 py-1.5 text-caption text-muted-foreground shadow-[inset_0_0_0_1px_var(--line)]"
                >
                  <StatusGlyph status="failed" size={12} label={null} />
                  <span className="min-w-0 flex-1">{error.text}</span>
                </p>
              ))}
              {remote.notes.map((note) => (
                <p key={note.key} role="status" className="m-0 px-2 pt-2 text-caption text-muted-foreground">
                  {note.text}
                </p>
              ))}
              {remote.searching && (
                <p role="status" className="m-0 px-2 pt-2 text-caption text-(--text-3)">
                  {t('Searching…')}
                </p>
              )}
              {load.state === 'first-load' && !remote.searching && <LoadingLine />}
              {groups.map((group) => (
                <section key={group.group} aria-label={ISSUE_GROUP_LABEL[group.group]()} className="flex flex-col">
                  <h2 className="m-0 flex h-8 items-center gap-1.5 px-2 pt-2 text-caption font-medium text-muted-foreground">
                    {group.group === 'yours' ? (
                      <UserRound size={13} className="text-(--text-3)" aria-hidden="true" />
                    ) : (
                      <UsersRound size={13} className="text-(--text-3)" aria-hidden="true" />
                    )}
                    {ISSUE_GROUP_LABEL[group.group]()}
                    <span className="font-normal text-(--text-3) tabular-nums">{group.rows.length}</span>
                  </h2>
                  {group.rows.map(row)}
                </section>
              ))}
              {searching &&
                cappedSearchNotes(remote.answered.flatMap(({ list }) => list.capped ?? [])).map((note) => (
                  <p key={note} className="m-0 px-2 pt-2 text-caption text-(--text-3)">
                    {note}
                  </p>
                ))}
              {!searching && load.state !== 'first-load' && (
                <LoadMoreRow
                  label={t('Load more issues')}
                  more={moreIssues}
                  loading={loadingMore}
                  error={moreError ? errorText(moreError) : null}
                  notes={cappedIssueNotes(lists.flatMap(({ query }) => query.data?.capped ?? []))}
                  onLoadMore={() => setPages((count) => count + 1)}
                />
              )}
              {load.state === 'empty' && (
                <p className="m-0 px-2 py-3 text-caption text-muted-foreground">
                  {searching
                    ? t('No issues match “{0}”', { '0': search.trim() })
                    : state === 'open'
                      ? t('No open issues')
                      : state === 'closed'
                        ? t('No closed issues')
                        : t('No issues')}
                </p>
              )}
              {noTracker && <ConnectTrackers />}
            </div>
          </>
        }
        detail={
          open ? (
            <IssueView
              key={open.issue.url}
              row={open}
              trackerName={trackerName(open.issue.tracker)}
              hostName={hostName(open.host)}
              source={sourceOf(open.host)}
            />
          ) : null
        }
      />
    </div>
  )
}

/** Trackers whose lists show only their first issues, named once each. */
const cappedIssueNotes = (names: readonly string[]) =>
  [...new Set(names)].map((name) => t('Showing only the first issues from {0}', { '0': name }))

const cappedSearchNotes = (names: readonly string[]) =>
  [...new Set(names)].map((name) => t('Showing only the first matches from {0}', { '0': name }))

function YoursTag() {
  return (
    <span className="inline-flex h-[18px] flex-none items-center rounded-(--radius-chip) bg-hover px-1.5 text-micro font-medium text-muted-foreground">
      {t('Yours')}
    </span>
  )
}

/** Not started, under way (half filled) or finished, beside the tracker's own word for it. */
function ProgressRing({ progress }: { progress: ReturnType<typeof issueProgress> }) {
  if (progress === 'done') return <StatusGlyph status="done" size={10} label={null} />
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-2 flex-none rounded-full',
        progress === 'started'
          ? 'bg-[linear-gradient(90deg,var(--text-2)_50%,transparent_50%)] shadow-[inset_0_0_0_1.5px_var(--text-2)]'
          : 'shadow-[inset_0_0_0_1.5px_var(--text-3)]',
      )}
    />
  )
}

/** Jira and Linear are built into Ramu: one sign-in in Connectors and their issues list here. */
function ConnectTrackers() {
  return (
    <div className="mt-4 flex flex-wrap items-center gap-2 rounded-(--radius-m) py-2.5 pr-2.5 pl-3 shadow-[inset_0_0_0_1px_var(--line)]">
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="text-control font-medium text-foreground">{t('Connect Jira or Linear')}</span>
        <span className="text-caption text-(--text-3)">
          {t('Sign in once and the issues assigned to you there are listed here too.')}
        </span>
      </span>
      <Button size="sm" variant="outline" onClick={() => addConnector('jira')}>
        <BrandIcon brand="atlassian" size={12} />
        {t('Sign in to Jira')}
      </Button>
      <Button size="sm" variant="outline" onClick={() => addConnector('linear')}>
        <BrandIcon brand="linear" size={12} />
        {t('Sign in to Linear')}
      </Button>
    </div>
  )
}

const ISSUE_GROUP_LABEL = {
  yours: () => t('Assigned to you'),
  others: () => t('Mentioning you or in your projects'),
}

function TrackerMark({ tracker }: { tracker: TrackedIssue['tracker'] }) {
  if (tracker === 'github' || tracker === 'gitlab')
    return <BrandIcon brand={forgeBrand(tracker)} size={12} className="flex-none" />
  if (tracker === 'jira' || tracker === 'linear')
    return <BrandIcon brand={tracker === 'jira' ? 'atlassian' : 'linear'} size={12} className="flex-none" />
  return <CircleDot size={12} className="flex-none text-muted-foreground" aria-hidden />
}

/** Starts a thread from an issue in one of its host's projects, with the issue's brief. */
function useStartFromIssue(row: IssueRow) {
  const { select } = useHostSelection()
  const [error, setError] = useState<string | null>(null)
  const start = async (projectId: string) => {
    setError(null)
    try {
      const brief = await queryInvokerFor(row.host)('issues.brief', row.issue.id)
      newThreadFromIssue({ id: row.issue.id, prompt: brief.prompt, host: row.host, projectId })
      select(row.host, { kind: 'new', projectId })
    } catch (e) {
      setError(errorText(e))
    }
  }
  return { start, error }
}

/** The chosen issue: what it is and where it stands, the threads and pull requests on it, and Start a thread. */
function IssueView({
  row,
  trackerName,
  hostName,
  source,
}: {
  row: IssueRow
  trackerName: string
  hostName: string
  source: HostThreads | undefined
}) {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const pulls = useOpenPullRequestRows()
  const { issue, host } = row
  const { start, error } = useStartFromIssue(row)
  const projects = source?.projects ?? []
  // The issue's own project first; without one, the host's first project, with every other in the menu.
  const home = row.projectId ?? projects[0]?.id ?? null
  const homeName = projects.find((entry) => entry.id === home)?.name ?? row.projectName
  const choices: MenuEntry[] = projects.map((entry) => ({
    key: entry.id,
    label: entry.name,
    selected: entry.id === home,
    onSelect: () => void start(entry.id),
  }))
  const openInBrowser = t('Open {0} in the browser', { '0': issue.key })
  const glyphOf = (taskId: string) => {
    const task = source?.tasks.find((entry) => entry.id === taskId)
    const status = task ? threadStatus(task, false) : null
    return status ? statusKind(status) : task?.doneAt ? 'done' : 'idle'
  }
  return (
    <article className="flex w-full max-w-[760px] flex-col gap-4 px-7 pt-[22px] pb-10" aria-label={issue.title}>
      {/* Laid out as the pull request page: where it lives on top, the title, then where it stands. */}
      <header className="flex flex-col gap-2">
        <div className="flex min-w-0 items-center gap-1.5 text-caption text-(--text-3)">
          <TrackerMark tracker={issue.tracker} />
          <span className="min-w-0 truncate" title={trackerName}>
            {issue.key}
          </span>
          <span className="flex-1" />
          {hostName && (
            <span className="inline-flex flex-none items-center gap-1">
              <DeviceIcon name={hostName} size={12} />
              {hostName}
            </span>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="flex-none"
            aria-label={openInBrowser}
            title={openInBrowser}
            onClick={() => void ramu.invoke('app.openExternal', issue.url).catch(() => {})}
          >
            <ExternalLink size={12} aria-hidden />
            {t('Open in browser')}
          </Button>
        </div>
        <h1 className="m-0 text-heading leading-snug font-semibold tracking-[-0.01em] text-foreground [overflow-wrap:anywhere]">
          {issue.title}
        </h1>
        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-(--text-3)">
          {[
            issue.status || issue.state === 'closed' ? (
              <span
                key="state"
                className={cn('font-medium', issue.state === 'closed' ? 'text-muted-foreground' : 'text-ok')}
              >
                {issue.status || t('Closed')}
              </span>
            ) : null,
            issue.assignedToMe ? <YoursTag key="yours" /> : null,
            row.projectName ? <span key="project">{row.projectName}</span> : null,
            issue.updatedAt > 0 ? (
              <span key="updated" className="tabular-nums" title={new Date(issue.updatedAt).toLocaleString()}>
                {t('Updated {0}', { '0': timeAgo(issue.updatedAt) })}
              </span>
            ) : null,
          ]
            .filter(Boolean)
            .flatMap((item, index) =>
              index
                ? [
                    <span key={`dot${index}`} aria-hidden="true">
                      ·
                    </span>,
                    item,
                  ]
                : [item],
            )}
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-1.5">
        <SplitButton
          disabled={!home}
          title={homeName ? t('Starts it in {0}', { '0': homeName }) : t('This host has no project to start it in')}
          onClick={() => home && void start(home)}
          menuLabel={t('Choose the project')}
          items={choices}
        >
          <SquarePen size={14} aria-hidden />
          {t('Start a thread')}
        </SplitButton>
      </div>
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      {issue.excerpt ? (
        <p className="m-0 text-body leading-relaxed whitespace-pre-wrap text-muted-foreground">{issue.excerpt}</p>
      ) : (
        <p className="m-0 text-caption text-muted-foreground">{t('No description.')}</p>
      )}
      {(issue.threads.length > 0 || issue.pullRequests.length > 0) && (
        <section className="flex flex-col" aria-label={t('Work on this issue')}>
          <h2 className="m-0 flex h-[26px] items-center text-caption font-semibold text-(--text-3)">
            {t('Work on this issue')}
          </h2>
          {issue.threads.map((thread) => (
            <Row
              key={thread.taskId}
              className="-mx-2 w-auto"
              lead={<StatusGlyph status={glyphOf(thread.taskId)} size={14} />}
              title={thread.title}
              meta={t('thread')}
              onClick={() => select(host, { kind: 'task', taskId: thread.taskId })}
            />
          ))}
          {issue.pullRequests.map((pr) => {
            const listed = pulls.find((entry) => entry.pr.url === pr.url)
            return (
              <Row
                key={pr.url}
                className="-mx-2 w-auto"
                lead={<PullRequestIcon pr={{ state: pr.state, draft: listed?.pr.draft ?? false }} size={14} />}
                title={`#${pr.number} ${pr.title}`}
                aside={
                  listed ? (
                    <StateWord state={urgentBadge(pullRequestStateOf(listed.pr, {}, listed.stage))} />
                  ) : pr.state !== 'open' ? (
                    <StateWord state={pullRequestStageBadge(pr.state)} />
                  ) : undefined
                }
                onClick={() => showPullRequest(ws, pr.url, pr.state !== 'open')}
              />
            )
          })}
        </section>
      )}
      <p className="m-0 text-caption text-(--text-3)">
        {t("Start a thread opens a new thread in its project with the issue's brief already written.")}
      </p>
    </article>
  )
}

/** A linked pull request in one word: the badge its list row shows beside its lifecycle, or the lifecycle alone. */
const urgentBadge = (state: PullRequestState) => state.urgent ?? state.lifecycle
