import { useRef, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { mergedIssueRows, type IssueRow, type IssueState, type TrackedIssue } from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { BUILT_IN_CONNECTOR_INDEX } from '@ramu/shared/plugins'
import type { Computer } from '@ramu/shared/types'
import { CircleDot, ExternalLink, GitPullRequest, MessageCircle, RefreshCw, SquarePen } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Pill } from '@/components/tone'
import { InlineAction } from '@/components/inline-action'
import { BrandIcon } from '@/components/brand-icon'
import { ContentSkeleton } from '@/components/content-skeleton'
import { ListGroup, ListRow, SectionEmpty, SectionList } from '../navigation/SectionLayout'
import { t, useLanguage } from '../i18n'
import { Dropdown, Menu, timeAgo, type MenuEntry } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { showPullRequest } from '../git/PullRequestsPage'
import { keptPullRequestRead } from '../git/keptPullRequests'
import { useHostThreads } from './hostThreads'
import { newThreadFromIssue } from '../NewThread'
import { reviewPluginInstall } from '../connectors/openToolSettings'
import { ramu } from '../ipc'
import { errorText } from '../lib/errors'

const ALL = ''
/** Issues each host sends; the list is one page, filtered here. */
const LIMIT = 200

/** Every connected host's issues for one state; `refresh` skips the host's short cache once. */
function useHostsIssues(computers: Computer[], state: IssueState | 'all') {
  const forced = useRef(new Set<string>())
  const results = useQueries({
    queries: computers.map((host) => ({
      queryKey: ipcQueryKeyOn(host.id, 'issues.list', state),
      queryFn: () => queryInvokerFor(host.id)('issues.list', { state, limit: LIMIT }, forced.current.delete(host.id)),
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
 * Issues: every connected tracker's issues on every host, listed beside the one chosen, which shows what it is about,
 * the threads and pull requests on it, and Start a thread.
 */
export function IssuesPage() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const [state, setState] = useState<IssueState | 'all'>('open')
  const [tracker, setTracker] = useState(ALL)
  const [project, setProject] = useState(ALL)
  const [refreshing, setRefreshing] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const lists = useHostsIssues(computers, state)
  const sources = useHostThreads(computers)
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? ''
  const answered = lists.flatMap(({ host, query }) => (query.data ? [{ host: host.id, list: query.data }] : []))
  const rows = mergedIssueRows(answered)
  const trackers = [
    ...new Map(answered.flatMap(({ list }) => list.trackers.map((entry) => [entry.id, entry]))).values(),
  ]
  const trackerName = (id: string) => trackers.find((entry) => entry.id === id)?.name ?? id
  const projects = [...new Set(rows.flatMap((row) => (row.projectName ? [row.projectName] : [])))].sort((a, b) =>
    a.localeCompare(b),
  )
  const shown = rows.filter(
    (row) => (tracker === ALL || row.issue.tracker === tracker) && (project === ALL || row.projectName === project),
  )
  const errors = answered.flatMap(({ host, list }) =>
    list.errors.map((error) => ({
      key: `${host}:${error.tracker}:${error.message}`,
      text: `${trackerName(error.tracker)}: ${error.message}`,
    })),
  )
  const loading = lists.some(({ query }) => query.isLoading)
  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all(lists.filter(({ host }) => host.status === 'connected').map((entry) => entry.refresh()))
    } finally {
      setRefreshing(false)
    }
  }
  const projectsOf = (host: string) => sources.find((source) => source.host === host)?.projects ?? []
  const many = computers.length > 1
  const open = rows.find((row) => row.issue.url === selected)
  const noTracker = !loading && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear')

  const row = (entry: IssueRow) => (
    <ListRow
      key={entry.issue.url}
      icon={<TrackerMark issue={entry.issue} />}
      title={entry.issue.title}
      selected={entry.issue.url === selected}
      trailing={
        entry.issue.updatedAt ? (
          <span className="flex-none text-caption tabular-nums text-muted-foreground">
            {timeAgo(entry.issue.updatedAt)}
          </span>
        ) : undefined
      }
      status={[
        entry.issue.key,
        entry.issue.status,
        entry.issue.assignedToMe ? t('Yours') : '',
        entry.projectName ?? '',
        many ? hostName(entry.host) : '',
      ]
        .filter(Boolean)
        .join(' · ')}
      onClick={() => setSelected(entry.issue.url)}
    />
  )
  // With issues from several trackers, each tracker is a group; one tracker needs no heading.
  const trackerIds = [...new Set(shown.map((entry) => entry.issue.tracker))]
  const groups =
    trackerIds.length > 1
      ? trackerIds.map((id) => ({ id, rows: shown.filter((entry) => entry.issue.tracker === id) }))
      : null

  return (
    <>
      <SectionList
        label={t('Issues')}
        actions={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Refresh issues')}
            title={t('Refresh')}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />
          </Button>
        }
        toolbar={
          <div className="flex flex-wrap items-center gap-1.5">
            <Dropdown
              label={t('State')}
              className={FILTER}
              value={state}
              onChange={(value) => setState(value as IssueState | 'all')}
              options={[
                { value: 'open', label: t('Open issues') },
                { value: 'closed', label: t('Closed issues') },
                { value: 'all', label: t('All issues') },
              ]}
            />
            {trackers.length > 1 && (
              <Dropdown
                label={t('Tracker')}
                className={FILTER}
                value={tracker}
                onChange={setTracker}
                options={[
                  { value: ALL, label: t('All trackers') },
                  ...trackers.map((entry) => ({ value: entry.id, label: entry.name })),
                ]}
              />
            )}
            {projects.length > 0 && (
              <Dropdown
                label={t('Project')}
                className={FILTER}
                value={project}
                onChange={setProject}
                options={[
                  { value: ALL, label: t('All projects') },
                  ...projects.map((name) => ({ value: name, label: name })),
                ]}
              />
            )}
          </div>
        }
      >
        {errors.map((error) => (
          <p key={error.key} role="status" className="m-0 px-2 text-caption text-muted-foreground">
            {error.text}
          </p>
        ))}
        {loading && !shown.length && <ContentSkeleton />}
        {groups
          ? groups.map((group) => (
              <ListGroup
                key={group.id}
                id={`issues:${group.id}`}
                title={trackerName(group.id)}
                count={group.rows.length}
              >
                {group.rows.map(row)}
              </ListGroup>
            ))
          : shown.map(row)}
        {!loading && !shown.length && (
          <p className="m-0 px-2 py-1 text-caption text-muted-foreground">
            {state === 'open' ? t('No open issues') : state === 'closed' ? t('No closed issues') : t('No issues')}
          </p>
        )}
      </SectionList>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]">
        {open ? (
          <IssueView
            key={open.issue.url}
            row={open}
            trackerName={trackerName(open.issue.tracker)}
            hostName={many ? hostName(open.host) : ''}
            projects={projectsOf(open.host)}
          />
        ) : (
          <div className="flex flex-1 flex-col">
            <SectionEmpty
              icon={<CircleDot />}
              title={shown.length ? t('Choose an issue') : t('No issues here')}
              detail={t('Issues assigned to you, mentioning you or in your projects are listed here.')}
            />
            {noTracker && (
              <div className="mx-auto w-full max-w-[560px] px-6 pb-10">
                <ConnectTrackers />
              </div>
            )}
          </div>
        )}
      </div>
    </>
  )
}

// Filters wrap in the list column; select triggers otherwise stretch to its width.
const FILTER = 'w-auto! max-w-[160px]'

/** Jira and Linear are built into Ramu: one sign-in in Connectors and their issues list here. */
function ConnectTrackers() {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-(--radius-m) bg-fill px-3 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-control text-foreground">{t('Connect Jira or Linear')}</span>
        <span className="text-caption text-muted-foreground">
          {t('Sign in once and the issues assigned to you there are listed here too.')}
        </span>
      </span>
      <Button size="sm" variant="secondary" onClick={() => reviewPluginInstall(BUILT_IN_CONNECTOR_INDEX, 'jira')}>
        <BrandIcon brand="atlassian" size={12} />
        {t('Sign in to Jira')}
      </Button>
      <Button size="sm" variant="secondary" onClick={() => reviewPluginInstall(BUILT_IN_CONNECTOR_INDEX, 'linear')}>
        <BrandIcon brand="linear" size={12} />
        {t('Sign in to Linear')}
      </Button>
    </div>
  )
}

function TrackerMark({ issue }: { issue: TrackedIssue }) {
  if (issue.tracker === 'github' || issue.tracker === 'gitlab')
    return <BrandIcon brand={forgeBrand(issue.tracker)} size={12} className="flex-none" />
  if (issue.tracker === 'jira' || issue.tracker === 'linear')
    return <BrandIcon brand={issue.tracker === 'jira' ? 'atlassian' : 'linear'} size={12} className="flex-none" />
  return <CircleDot size={12} className="flex-none text-muted-foreground" aria-hidden />
}

/** One issue: what it is and where it stands, the threads and pull requests on it, and New thread. */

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
  projects,
}: {
  row: IssueRow
  trackerName: string
  hostName: string
  projects: { id: string; name: string }[]
}) {
  useLanguage()
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const { issue, host } = row
  const { start, error } = useStartFromIssue(row)
  const choices: MenuEntry[] = projects.map((entry) => ({
    key: entry.id,
    label: entry.name,
    onSelect: () => void start(entry.id),
  }))
  const openInBrowser = t('Open {0} in the browser', { '0': issue.key })
  return (
    <article className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-6 pb-10" aria-label={issue.title}>
      <header className="flex flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <TrackerMark issue={issue} />
          <span title={trackerName}>{issue.key}</span>
          {issue.state === 'closed' && <Pill>{t('Closed')}</Pill>}
          {issue.status && <span>{issue.status}</span>}
          {issue.assignedToMe && <Pill>{t('Yours')}</Pill>}
          {row.projectName && <span>{row.projectName}</span>}
          {hostName && <span>{hostName}</span>}
          {issue.updatedAt > 0 && <span className="ml-auto tabular-nums">{timeAgo(issue.updatedAt)}</span>}
        </div>
        <h1 className="m-0 text-heading font-semibold text-foreground">{issue.title}</h1>
      </header>
      <div className="flex flex-wrap items-center gap-2">
        {row.projectId ? (
          <Button variant="default" onClick={() => void start(row.projectId!)}>
            <SquarePen size={14} aria-hidden />
            {t('Start a thread')}
          </Button>
        ) : (
          <Menu
            standard
            label={t('Start a thread')}
            disabled={!choices.length}
            items={choices}
            menuClassName="max-h-[60vh] overflow-auto"
            className="flex min-h-8 items-center gap-1.5 rounded-(--radius-s) bg-fill px-3 text-control text-foreground hover:bg-fill-hover"
            icon={
              <>
                <SquarePen size={14} aria-hidden />
                {t('Start a thread')}
              </>
            }
          />
        )}
        <Button
          variant="secondary"
          aria-label={openInBrowser}
          title={openInBrowser}
          onClick={() => void ramu.invoke('app.openExternal', issue.url).catch(() => {})}
        >
          <ExternalLink size={13} aria-hidden />
          {t('Open in browser')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      {issue.excerpt ? (
        <p className="m-0 whitespace-pre-wrap text-body text-muted-foreground">{issue.excerpt}</p>
      ) : (
        <p className="m-0 text-caption text-muted-foreground">{t('No description.')}</p>
      )}
      {(issue.threads.length > 0 || issue.pullRequests.length > 0) && (
        <section className="flex flex-col items-start gap-1" aria-label={t('Work on this issue')}>
          <h2 className="m-0 text-control font-medium text-muted-foreground">{t('Work on this issue')}</h2>
          {issue.threads.map((thread) => (
            <InlineAction
              key={thread.taskId}
              tone="muted"
              className="inline-flex items-center gap-1.5"
              title={t('Open thread')}
              onClick={() => select(host, { kind: 'task', taskId: thread.taskId })}
            >
              <MessageCircle size={12} aria-hidden />
              {thread.title}
            </InlineAction>
          ))}
          {issue.pullRequests.map((pr) => (
            <InlineAction
              key={pr.url}
              tone="muted"
              className="inline-flex items-center gap-1.5"
              title={pr.title}
              onClick={() => showPullRequest(ws, pr.url, pr.state !== 'open')}
            >
              <GitPullRequest size={12} aria-hidden />#{pr.number} {pr.title}
            </InlineAction>
          ))}
        </section>
      )}
    </article>
  )
}
