import {
  ClearFilters,
  DETAIL_COLUMN_CLASS,
  DetailHeader,
  ListToolbar,
  ServiceLink,
  RefreshButton,
  ToolbarFilter,
  ToolbarSearch,
} from '@/components/page-header'
import { HostLabel, hostPlaceName } from '@/components/host-picker'
import { InlineNote } from '@/components/inline-note'
import { OfflineHostsLine, useOfflineEmpty } from '@/components/offline-hosts'
import { useAwayHosts } from '../workspace/awayHosts'
import { RowSection } from '@/components/list-row'
import { PAGE_EMPTY_CLASS } from '@/components/page-tabs'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/components/ui/empty'
import { ListDetail } from '@/components/list-detail'
import { Pill } from '@/components/tone'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQueries, useQueryClient, type QueryKey } from '@tanstack/react-query'
import {
  issueProgress,
  issueProjectWord,
  issueStatusWord,
  issuesByOwner,
  issueSearchTerm,
  issueSearchUnsupported,
  ISSUE_SEARCH_DEBOUNCE,
  mergedIssueRows,
  searchedIssueRows,
  type IssueList,
  type IssuePageFilter,
  type IssueRow,
  type IssueState,
  type IssueThreadLink,
  type TrackedIssue,
} from '@ramu/shared/issues'
import {
  ISSUE_LIST_LIMIT,
  issuePageFilter,
  issuePagesKey,
  issuePagesOf,
  type HeldIssues,
  type IssuePages,
} from '@ramu/shared/issuePages'
import { forgeBrand } from '@ramu/shared/brands'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import type { Computer } from '@ramu/shared/types'
import { CircleDot, UserRound, UsersRound } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { BrandIcon } from '@/components/brand-icon'
import { LoadingLine } from '@/components/loading-line'
import { StillReading } from '@/components/still-reading'
import { LoadMoreRow } from '@/components/load-more-row'
import { useLoadState } from '../lib/useLoadState'
import { Row } from '@/components/list-row'
import { PageTabs } from '@/components/page-tabs'
import { PageHeader } from '@/components/page-header'
import { SearchField } from '@/components/search-field'
import { ChipMenu } from '@/components/chip-menu'
import { StatusGlyph } from '@/components/status-glyph'
import { DeviceIcon } from '@/components/device-icon'
import { Combobox } from '@/components/combobox'
import { TOOLBAR_CONTROL_CLASS } from '@/components/button-classes'
import { t, useLanguage } from '../i18n'
import { timeAgo } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { readIssueList } from '../git/arrivingLists'
import { showPullRequest, useOpenPullRequestRows } from '../git/PullRequestsPage'
import { pullRequestStageBadge, pullRequestStatusOf } from '@ramu/shared/pullRequestState'
import { PullRequestIcon, StateWord } from '../git/PullRequestIcon'
import { keptPullRequestRead, keptReadAt } from '../git/keptPullRequests'
import { useHostThreads } from './hostThreads'
import { IssueBrief, IssueRowStart, IssueStart, useIssuePlaces, useIssueStart, type IssuePlaces } from './IssueStart'
import { IssueFacts, IssueText, useIssueDetail } from './IssueText'
import { addConnector } from '../connectors/openToolSettings'
import { errorText } from '../lib/errors'
import { chosenIdentity, identityChoices, threadIdentity } from '@ramu/shared/identities'
import { useHostsIdentities } from '../workspace/identities'

const ALL = ''
const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
/** The newest issues of every connected host for one state; `refresh` skips the host's short cache once. */
function useHostsIssues(computers: Computer[], state: IssueState | 'all') {
  const forced = useRef(new Set<string>())
  const results = useQueries({
    queries: computers.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'issues.list', state),
      queryFn: (query: { queryKey: QueryKey; signal: AbortSignal }) =>
        readIssueList(host.id, query, { state, limit: ISSUE_LIST_LIMIT }, forced.current.delete(host.id)),
      placeholderData: (previous: IssueList | undefined) => previous,
      // Opens on the list this device last read, after a restart too, so the Issues tab does not vanish while reading.
      ...keptPullRequestRead(host.id, 'issues.list', state),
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
 * What shows of the hosts' issues, and Load more, which reads the hosts' next ones below them. It starts from the
 * newest again when the state or a filter changes.
 */
function useIssuePages(held: readonly HeldIssues[], filters: ReadonlyMap<string, IssuePageFilter>) {
  const key = issuePagesKey([...filters])
  const pages = useMemo(
    () => issuePagesOf((host, method, ...args) => queryInvokerFor(host)(method, ...args), key),
    [key],
  )
  useSyncExternalStore(pages.subscribe, pages.state)
  const { lists, more } = pages.view(held)
  // A filter whose issues all lie further down reads on by itself, once.
  const looked = useRef<IssuePages | null>(null)
  const empty = held.length > 0 && more && !lists.some(({ list }) => list.issues.length || list.reading)
  useEffect(() => {
    if (!empty || looked.current === pages) return
    looked.current = pages
    void pages.more()
  }, [empty, pages])
  return { lists, more, pages }
}

/**
 * The connected hosts' own search for what is typed, asked once typing pauses. A host that cannot answer (too old,
 * out of reach or failing) is searched only in the issues already loaded; `notes` says so for one that is connected.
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
    : hosts.flatMap((host, index) => {
        const error = results[index]!.error
        if (!(current && error)) return []
        const values = { '0': host.name }
        const why = issueSearchUnsupported(error)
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
  const queries = useQueryClient()
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const lists = useHostsIssues(computers, state)
  const places = useIssuePlaces(computers, useHostThreads(computers))
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? ''
  const identityHosts = computers.map((computer) => computer.id)
  const identitySnapshots = useHostsIdentities(identityHosts)
  const identityList = identityChoices(identitySnapshots)
  const onlyIdentity = chosenIdentity(identityList, identity)
  const held = lists.flatMap(({ host, query }) =>
    query.data
      ? [
          {
            host: host.id,
            // The state shown before stands in while this one is read, and does not continue here.
            list: query.isPlaceholderData ? { ...query.data, next: null } : query.data,
            away: host.status !== 'connected',
          },
        ]
      : [],
  )
  const inOnlyIdentity = (host: string, id: string) =>
    !!onlyIdentity?.ids.includes(threadIdentity(identitySnapshots[identityHosts.indexOf(host)] ?? null, id) ?? '')
  const {
    lists: answered,
    more: moreIssues,
    pages,
  } = useIssuePages(
    held,
    new Map(
      held.map(({ host, list }) => [
        host,
        issuePageFilter(list, {
          state,
          tracker,
          project,
          inIdentity: onlyIdentity ? (id) => inOnlyIdentity(host, id) : null,
        }),
      ]),
    ),
  )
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
  const projects = [
    ...new Set([...mergedIssueRows(held), ...loaded, ...rows].flatMap((row) => row.projectName ?? [])),
  ].sort((a, b) => a.localeCompare(b))
  // An issue in no project came from a tracker account rather than a project, so it shows under every identity.
  const inIdentity = (row: IssueRow) => !onlyIdentity || !row.projectId || inOnlyIdentity(row.host, row.projectId)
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
  const reading = [...new Set(answered.flatMap(({ list }) => list.reading?.map((entry) => entry.name) ?? []))]
  const loading = lists.some(({ query }) => query.isLoading)
  const refresh = async () => {
    setRefreshing(true)
    try {
      const [read] = await Promise.all([
        Promise.all(
          lists
            .filter(({ host }) => host.status === 'connected')
            .map(async (entry) => ({ host: entry.host.id, list: (await entry.refresh()).data, away: false })),
        ),
        remote.refresh(),
        queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[2] === 'issues.read' }),
      ])
      const fresh = new Map(read.flatMap(({ list, ...entry }) => (list ? [[entry.host, { ...entry, list }]] : [])))
      await pages.refresh(held.map((entry) => fresh.get(entry.host) ?? entry))
    } finally {
      setRefreshing(false)
    }
  }
  const isOnline = (host: string) => computers.find((computer) => computer.id === host)?.status === 'connected'
  const open = rows.find((row) => row.issue.url === selected)
  const noTracker = !loading && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear')
  const groups = issuesByOwner(shown)
  const load = useLoadState({ hasData: shown.length > 0, loading: loading || reading.length > 0 || remote.searching })
  const away = useAwayHosts(computers)
  const offline = {
    hosts: computers,
    away,
    saved: (id: string) => {
      const query = lists.find(({ host }) => host.id === id)?.query
      return query?.data ? { at: query.dataUpdatedAt || keptReadAt(id, 'issues.list', state) } : null
    },
  }
  const offlineEmpty = useOfflineEmpty(offline, <CircleDot />)
  const root = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLDivElement>(null)
  // `/` searches from anywhere on the page when focus is not typing, as on Pull requests.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const node = root.current
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      if (!node?.isConnected || !node.checkVisibility() || typing(event.target)) return
      event.preventDefault()
      searchRef.current?.querySelector('input')?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const row = (entry: IssueRow) => {
    const status = issueStatusWord(entry.issue)
    const project = issueProjectWord(entry.issue.key, entry.projectName)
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
        // The second line reads left to right: the key, then the tracker's own status and the repository where they say
        // more than the mark and the key do. With several hosts, the host's mark is at the end under the time.
        reason={
          <span className="flex min-w-0 items-center gap-1.5">
            <TrackerMark tracker={entry.issue.tracker} />
            <span className="min-w-0 truncate text-(--text-3) tabular-nums" title={trackerName(entry.issue.tracker)}>
              {entry.issue.key}
            </span>
            {status && (
              <>
                <span aria-hidden="true">·</span>
                <ProgressRing progress={issueProgress(entry.issue)} />
                <span className="flex-none">{status}</span>
              </>
            )}
            {project && (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 truncate">{project}</span>
              </>
            )}
          </span>
        }
        aside={
          computers.length > 1 ? (
            <span className="inline-flex w-3.5 justify-center" title={hostName(entry.host)}>
              <DeviceIcon name={hostName(entry.host)} size={13} />
            </span>
          ) : undefined
        }
        meta={entry.issue.updatedAt ? timeAgo(entry.issue.updatedAt) : ''}
        action={<IssueRowStart row={entry} places={places} />}
        selected={entry.issue.url === selected}
        offline={away.has(entry.host)}
        onClick={() => setSelected(entry.issue.url)}
      />
    )
  }

  return (
    <div ref={root} className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        icon={CircleDot}
        title={t('Issues')}
        tabs={
          <PageTabs
            label={t('State')}
            value={state}
            onChange={setState}
            tabs={[
              { value: 'open', label: t('Open') },
              { value: 'closed', label: t('Closed') },
              { value: 'all', label: t('All') },
            ]}
          />
        }
        actions={
          <RefreshButton
            label={t('Refresh issues')}
            title={t('Assigned to you, mentioning you or in your repositories')}
            busy={refreshing}
            onClick={() => void refresh()}
          />
        }
      />
      <ListDetail
        label={t('Issues')}
        onClose={() => setSelected(null)}
        list={
          <>
            {(trackers.length > 0 || projects.length > 0 || searching) && (
              <ListToolbar>
                <ToolbarSearch ref={searchRef}>
                  <SearchField
                    value={search}
                    onChange={setSearch}
                    label={t('Search issues')}
                    placeholder={t('Search title, description or number')}
                    size="sm"
                    shortcut="/"
                  />
                </ToolbarSearch>
                {trackers.length > 0 && (
                  <ToolbarFilter
                    chosen={tracker !== ALL}
                    clearLabel={t('Clear {0} filter', { '0': t('Tracker') })}
                    onClear={() => setTracker(ALL)}
                  >
                    <ChipMenu
                      label={t('Tracker')}
                      value={tracker}
                      onChange={setTracker}
                      options={[
                        { value: ALL, label: t('All trackers') },
                        ...trackers.map((entry) => ({ value: entry.id, label: entry.name })),
                      ]}
                    />
                  </ToolbarFilter>
                )}
                {identityList.length > 0 && (
                  <ToolbarFilter
                    chosen={!!onlyIdentity}
                    clearLabel={t('Clear identity filter')}
                    onClear={() => setIdentity(ALL)}
                  >
                    <Combobox
                      bare
                      label={t('Identity')}
                      value={onlyIdentity?.key ?? ALL}
                      onChange={setIdentity}
                      className={TOOLBAR_CONTROL_CLASS}
                      options={[
                        { value: ALL, label: t('All identities') },
                        ...identityList.map((choice) => ({ value: choice.key, label: choice.label })),
                      ]}
                    />
                  </ToolbarFilter>
                )}
                {projects.length > 0 && (
                  <ToolbarFilter
                    chosen={project !== ALL}
                    clearLabel={t('Clear {0} filter', { '0': t('Repository') })}
                    onClear={() => setProject(ALL)}
                  >
                    <Combobox
                      bare
                      label={t('Repository')}
                      searchPlaceholder={t('Search repositories')}
                      value={project}
                      onChange={setProject}
                      className={TOOLBAR_CONTROL_CLASS}
                      options={[
                        { value: ALL, label: t('All repositories') },
                        ...projects.map((name) => ({ value: name, label: name })),
                      ]}
                    />
                  </ToolbarFilter>
                )}
                <ClearFilters
                  count={[searching, tracker !== ALL, project !== ALL, !!onlyIdentity].filter(Boolean).length}
                  onClear={() => {
                    setSearch('')
                    setTracker(ALL)
                    setProject(ALL)
                    setIdentity(ALL)
                  }}
                />
              </ListToolbar>
            )}
            <div className="flex min-h-0 flex-1 flex-col overflow-auto px-3 pb-3 scroll-fade-y">
              {errors.map((error) => (
                <InlineNote
                  key={error.key}
                  className="mx-2 mb-2"
                  icon={<StatusGlyph status="failed" size={12} label={null} />}
                >
                  {error.text}
                </InlineNote>
              ))}
              <OfflineHostsLine
                {...offline}
                note={searching ? t('Search finds only the issues already loaded from it.') : undefined}
              />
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
              {load.state === 'first-load' && !remote.searching && !reading.length && <LoadingLine />}
              {groups.map((group) => (
                <RowSection
                  key={group.group}
                  title={ISSUE_GROUP_LABEL[group.group]()}
                  lead={
                    group.group === 'yours' ? (
                      <UserRound size={13} className="flex-none" aria-hidden="true" />
                    ) : (
                      <UsersRound size={13} className="flex-none" aria-hidden="true" />
                    )
                  }
                  count={group.rows.length}
                >
                  {group.rows.map(row)}
                </RowSection>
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
                  loading={pages.loading}
                  error={pages.error}
                  // Only an older host keeps a set number of issues; the others read on.
                  notes={cappedIssueNotes(
                    held.flatMap(({ list }) => (list.next === undefined ? (list.capped ?? []) : [])),
                  )}
                  onLoadMore={() => void pages.more()}
                />
              )}
              {offlineEmpty}
              {load.state === 'empty' && !offlineEmpty && (
                <Empty className={PAGE_EMPTY_CLASS}>
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <CircleDot />
                    </EmptyMedia>
                    <EmptyTitle>
                      {searching
                        ? t('No issues match “{0}”', { '0': search.trim() })
                        : state === 'open'
                          ? t('No open issues')
                          : state === 'closed'
                            ? t('No closed issues')
                            : t('No issues')}
                    </EmptyTitle>
                  </EmptyHeader>
                </Empty>
              )}
              <StillReading names={reading} />
              {noTracker && !offlineEmpty && <ConnectTrackers />}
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
              place={computers.length > 1 ? hostPlaceName(open.host, hostName(open.host)) : null}
              online={isOnline(open.host)}
              places={places}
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
  return <Pill>{t('Yours')}</Pill>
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
      <span className="flex min-w-0 flex-[1_1_260px] flex-col gap-px">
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
  repositories: () => t('In your repositories'),
  elsewhere: () => t('Elsewhere, involving you'),
}

function TrackerMark({ tracker }: { tracker: TrackedIssue['tracker'] }) {
  if (tracker === 'github' || tracker === 'gitlab')
    return <BrandIcon brand={forgeBrand(tracker)} size={12} className="flex-none" />
  if (tracker === 'jira' || tracker === 'linear')
    return <BrandIcon brand={tracker === 'jira' ? 'atlassian' : 'linear'} size={12} className="flex-none" />
  return <CircleDot size={12} className="flex-none text-muted-foreground" aria-hidden />
}

/** The chosen issue: what it is and where it stands, the threads and pull requests on it, and Start a thread. */
function IssueView({
  row,
  trackerName,
  hostName,
  place,
  online,
  places,
}: {
  row: IssueRow
  trackerName: string
  hostName: string
  /** The host it is worked on, named only when there are several. */
  place: string | null
  online: boolean
  places: IssuePlaces
}) {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const pulls = useOpenPullRequestRows()
  const { issue, host } = row
  const starting = useIssueStart(row, places)
  const read = useIssueDetail(row, online)
  const detail = read.data
  const glyphOf = ({ taskId, host: on = host }: IssueThreadLink) => {
    const task = places.hosts.find((entry) => entry.host === on)?.tasks.find((entry) => entry.id === taskId)
    const status = task ? threadStatus(task, false) : null
    return status ? statusKind(status) : task?.doneAt ? 'done' : 'idle'
  }
  return (
    <article className={cn(DETAIL_COLUMN_CLASS, 'mx-auto max-w-[860px] gap-4')} aria-label={issue.title}>
      <DetailHeader
        lead={
          <>
            <TrackerMark tracker={issue.tracker} />
            <span className="min-w-0 truncate" title={trackerName}>
              {issue.key}
            </span>
          </>
        }
        actions={
          <>
            {place && <HostLabel name={place} />}
            <IssueStart row={row} starting={starting}>
              <ServiceLink href={issue.url} label={t('Open {0} in the browser', { '0': issue.key })} />
            </IssueStart>
          </>
        }
        title={issue.title}
      >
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
          detail?.author && detail.createdAt > 0 ? (
            <span key="opened" className="tabular-nums" title={new Date(detail.createdAt).toLocaleString()}>
              {t('Opened by {0} {1}', { '0': detail.author.name, '1': timeAgo(detail.createdAt) })}
            </span>
          ) : null,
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
      </DetailHeader>
      <IssueBrief row={row} starting={starting} />
      <IssueFacts detail={detail} />
      {(issue.threads.length > 0 || issue.pullRequests.length > 0) && (
        <section className="flex flex-col" aria-label={t('Work on this issue')}>
          <h2 className="m-0 flex h-[26px] items-center text-caption font-semibold text-(--text-3)">
            {t('Work on this issue')}
          </h2>
          {issue.threads.map((thread) => (
            <Row
              key={`${thread.host ?? host}:${thread.taskId}`}
              className="-mx-2 w-auto"
              lead={<StatusGlyph status={glyphOf(thread)} size={14} />}
              title={thread.title}
              meta={thread.project ? t('project') : t('thread')}
              onClick={() => select(thread.host ?? host, { kind: 'task', taskId: thread.taskId })}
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
                    <StateWord state={pullRequestStatusOf(listed).badge} />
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
      <IssueText
        row={row}
        detail={detail}
        loading={read.isLoading}
        error={read.error}
        online={online}
        trackerName={trackerName}
        hostName={hostName}
        onRetry={() => void read.refetch()}
      />
    </article>
  )
}
