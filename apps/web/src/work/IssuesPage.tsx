import { useRef, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { mergedIssueRows, type IssueRow, type IssueState, type TrackedIssue } from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { BUILT_IN_CONNECTOR_INDEX } from '@ramu/shared/connectors'
import type { Computer } from '@ramu/shared/types'
import { CircleDot, ExternalLink, GitPullRequest, MessageCircle, RefreshCw, SquarePen } from '@/icons'
import { Button } from '@/components/desktop-button'
import { InlineAction } from '@/components/inline-action'
import { BrandIcon } from '@/components/brand-icon'
import { NeedsYouEmpty } from '../needs-you/NeedsYouParts'
import { t, useLanguage } from '../i18n'
import { Dropdown, Menu, timeAgo, type MenuEntry } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { showPullRequest } from '../git/PullRequestsPage'
import { useHostThreads } from '../sidebar/HostProjects'
import { newThreadFromIssue } from '../NewThread'
import { reviewConnectorInstall } from '../connectors/openToolSettings'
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

/** Whether any connected host has a tracker, so Work shows its Issues tab. */
export function useIssuesAvailable(): boolean {
  const computers = useComputers()?.computers ?? []
  return useHostsIssues(computers, 'open').some(({ query }) => query.data?.available === true)
}

/** Work → Issues: issues from every connected tracker on every host in one list, with New thread on each. */
export function IssuesPage() {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const [state, setState] = useState<IssueState | 'all'>('open')
  const [tracker, setTracker] = useState(ALL)
  const [project, setProject] = useState(ALL)
  const [refreshing, setRefreshing] = useState(false)
  const lists = useHostsIssues(computers, state)
  const sources = useHostThreads(computers)
  const hostName = (id: string) => computers.find((computer) => computer.id === id)?.name ?? ''
  const answered = lists.flatMap(({ host, query }) => (query.data ? [{ host: host.id, list: query.data }] : []))
  const rows = mergedIssueRows(answered)
  const trackers = [
    ...new Map(answered.flatMap(({ list }) => list.trackers.map((entry) => [entry.id, entry]))).values(),
  ]
  const projects = [...new Set(rows.flatMap((row) => (row.projectName ? [row.projectName] : [])))].sort((a, b) =>
    a.localeCompare(b),
  )
  const shown = rows.filter(
    (row) => (tracker === ALL || row.issue.tracker === tracker) && (project === ALL || row.projectName === project),
  )
  const errors = answered.flatMap(({ host, list }) =>
    list.errors.map((error) => ({
      key: `${host}:${error.tracker}:${error.message}`,
      text: `${trackers.find((entry) => entry.id === error.tracker)?.name ?? error.tracker}: ${error.message}`,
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

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-6 pt-4 pb-10">
        <div className="flex flex-wrap items-center gap-2">
          <Dropdown
            label={t('State')}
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
              value={tracker}
              onChange={setTracker}
              options={[
                { value: ALL, label: t('All trackers') },
                ...trackers.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
            />
          )}
          <Dropdown
            label={t('Project')}
            value={project}
            onChange={setProject}
            options={[
              { value: ALL, label: t('All projects') },
              ...projects.map((name) => ({ value: name, label: name })),
            ]}
          />
          <span className="ml-auto" />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t('Refresh')}
            title={t('Refresh')}
            disabled={refreshing}
            onClick={() => void refresh()}
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />
          </Button>
        </div>
        {errors.map((error) => (
          <p key={error.key} role="status" className="m-0 text-caption text-muted-foreground">
            {error.text}
          </p>
        ))}
        {shown.length ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0" aria-label={t('Issues')}>
            {shown.map((row) => (
              <li key={row.issue.url}>
                <IssueRowView
                  row={row}
                  trackerName={trackers.find((entry) => entry.id === row.issue.tracker)?.name ?? ''}
                  hostName={computers.length > 1 ? hostName(row.host) : ''}
                  projects={projectsOf(row.host)}
                />
              </li>
            ))}
          </ul>
        ) : loading ? null : (
          <NeedsYouEmpty
            icon={<CircleDot />}
            title={state === 'open' ? t('No open issues') : state === 'closed' ? t('No closed issues') : t('No issues')}
            detail={t('Issues assigned to you, mentioning you or in your projects are listed here.')}
          />
        )}
        {!loading && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear') && <ConnectTrackers />}
      </div>
    </div>
  )
}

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
      <Button size="sm" variant="secondary" onClick={() => reviewConnectorInstall(BUILT_IN_CONNECTOR_INDEX, 'jira')}>
        <BrandIcon brand="atlassian" size={12} />
        {t('Sign in to Jira')}
      </Button>
      <Button size="sm" variant="secondary" onClick={() => reviewConnectorInstall(BUILT_IN_CONNECTOR_INDEX, 'linear')}>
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
function IssueRowView({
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
  const ws = useWorkspace()
  const { select } = useHostSelection()
  const { issue, host } = row
  const [error, setError] = useState<string | null>(null)
  const start = async (projectId: string) => {
    setError(null)
    try {
      const brief = await queryInvokerFor(host)('issues.brief', issue.id)
      newThreadFromIssue({ id: issue.id, prompt: brief.prompt, host, projectId })
      select(host, { kind: 'new', projectId })
    } catch (e) {
      setError(errorText(e))
    }
  }
  const choices: MenuEntry[] = projects.map((entry) => ({
    key: entry.id,
    label: entry.name,
    onSelect: () => void start(entry.id),
  }))
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-(--radius-m) px-2 py-2 hover:bg-hover">
      <div className="flex min-w-0 items-center gap-2">
        <TrackerMark issue={issue} />
        <span className="min-w-0 flex-1 truncate text-control text-foreground" title={issue.title}>
          {issue.title}
        </span>
        <span className="flex-none text-caption text-muted-foreground tabular-nums">
          {issue.updatedAt ? timeAgo(issue.updatedAt) : ''}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t('Open {0} in the browser', { '0': issue.key })}
          title={t('Open {0} in the browser', { '0': issue.key })}
          onClick={() => void ramu.invoke('app.openExternal', issue.url).catch(() => {})}
        >
          <ExternalLink size={13} />
        </Button>
        {row.projectId ? (
          <Button variant="secondary" size="sm" onClick={() => void start(row.projectId!)}>
            <SquarePen size={13} aria-hidden />
            {t('New thread')}
          </Button>
        ) : (
          <Menu
            standard
            label={t('New thread')}
            align="end"
            disabled={!choices.length}
            items={choices}
            menuClassName="max-h-[60vh] overflow-auto"
            className="flex min-h-[26px] items-center gap-1.5 rounded-(--radius-s) bg-fill px-2 text-control text-foreground hover:bg-fill-hover"
            icon={
              <>
                <SquarePen size={13} aria-hidden />
                {t('New thread')}
              </>
            }
          />
        )}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-caption text-muted-foreground">
        <span title={trackerName}>{issue.key}</span>
        {issue.status && <span>{issue.status}</span>}
        {issue.assignedToMe && <span className="rounded-full bg-fill px-1.5 text-micro leading-4">{t('Yours')}</span>}
        {row.projectName && <span>{row.projectName}</span>}
        {hostName && <span>{hostName}</span>}
        {issue.threads.map((thread) => (
          <InlineAction
            key={thread.taskId}
            tone="muted"
            className="inline-flex items-center gap-1"
            title={t('Open thread')}
            onClick={() => select(host, { kind: 'task', taskId: thread.taskId })}
          >
            <MessageCircle size={11} aria-hidden />
            {thread.title}
          </InlineAction>
        ))}
        {issue.pullRequests.map((pr) => (
          <InlineAction
            key={pr.url}
            tone="muted"
            className="inline-flex items-center gap-1"
            title={pr.title}
            onClick={() => showPullRequest(ws, pr.url, pr.state !== 'open')}
          >
            <GitPullRequest size={11} aria-hidden />#{pr.number}
          </InlineAction>
        ))}
      </div>
      {error && (
        <p role="alert" className="m-0 pl-5 text-caption text-bad">
          {error}
        </p>
      )}
    </div>
  )
}
