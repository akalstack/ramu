import { useRef, useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import {
  issueProgress,
  issuesByTracker,
  mergedIssueRows,
  type IssueRow,
  type IssueState,
  type TrackedIssue,
} from '@ramu/shared/issues'
import { forgeBrand } from '@ramu/shared/brands'
import { BUILT_IN_CONNECTOR_INDEX } from '@ramu/shared/plugins'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import type { Computer } from '@ramu/shared/types'
import { CircleDot, ExternalLink, RefreshCw, SquarePen } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { BrandIcon } from '@/components/brand-icon'
import { ContentSkeleton } from '@/components/content-skeleton'
import { Row } from '@/components/list-row'
import { PageHeader } from '@/components/page-header'
import { ChipMenu } from '@/components/chip-menu'
import { SplitButton } from '@/components/split-button'
import { StatusGlyph } from '@/components/status-glyph'
import { DeviceIcon } from '@/components/device-icon'
import { Combobox } from '@/components/combobox'
import { CHIP_CLASS } from '@/components/button-classes'
import { SegmentedControl, SegmentedItem } from '@/components/choice-group'
import { SectionEmpty } from '../navigation/SectionLayout'
import { t, useLanguage } from '../i18n'
import { timeAgo, type MenuEntry } from '../Menu'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { showPullRequest, useOpenPullRequestRows } from '../git/PullRequestsPage'
import { PullRequestIcon, StageWord } from '../git/PullRequestIcon'
import { keptPullRequestRead } from '../git/keptPullRequests'
import { useHostThreads, type HostThreads } from './hostThreads'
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
 * Issues: every connected tracker's issues on every host, one row each grouped by tracker, listed beside the one
 * chosen, which shows what it is about, the threads and pull requests on it with their state, and Start a thread.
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
  const sourceOf = (host: string) => sources.find((source) => source.host === host)
  const open = rows.find((row) => row.issue.url === selected)
  const noTracker = !loading && !trackers.some((entry) => entry.kind === 'jira' || entry.kind === 'linear')
  const groups = issuesByTracker(shown)

  const row = (entry: IssueRow) => {
    const progress = issueProgress(entry.issue)
    return (
      <Row
        key={entry.issue.url}
        tooltip={entry.issue.title}
        lead={
          <CircleDot
            size={14}
            className={entry.issue.state === 'open' ? 'text-ok' : 'text-(--text-3)'}
            aria-label={entry.issue.state === 'open' ? t('Open') : t('Closed')}
          />
        }
        title={
          // The key stays beside the title, which gives way first, as the mockup's rows read.
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate">{entry.issue.title}</span>
            <span className="flex-none text-caption text-(--text-3) tabular-nums">{entry.issue.key}</span>
          </span>
        }
        aside={
          <>
            {entry.issue.assignedToMe && <YoursTag />}
            <span className="flex w-[84px] min-w-0 items-center gap-1.5 text-muted-foreground">
              <ProgressRing progress={progress} />
              <span className="min-w-0 truncate">{entry.issue.status}</span>
            </span>
            <span className="w-[72px] min-w-0 truncate" title={entry.projectName ?? undefined}>
              {entry.projectName ?? ''}
            </span>
            <span className="inline-flex w-3.5 justify-center" title={hostName(entry.host)}>
              <DeviceIcon name={hostName(entry.host)} size={13} />
            </span>
          </>
        }
        meta={
          <span className="inline-block w-7 text-right">
            {entry.issue.updatedAt ? timeAgo(entry.issue.updatedAt) : ''}
          </span>
        }
        selected={entry.issue.url === selected}
        onClick={() => setSelected(entry.issue.url)}
      />
    )
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        title={
          <>
            <h1 className="m-0 flex flex-none items-center gap-2 text-control font-semibold">
              <CircleDot size={16} className="text-muted-foreground" aria-hidden="true" />
              {t('Issues')}
            </h1>
            <SegmentedControl
              aria-label={t('State')}
              className="ml-2 flex-none"
              value={[state]}
              onValueChange={(values) => {
                const next = values[0]
                if (next === 'open' || next === 'closed' || next === 'all') setState(next)
              }}
            >
              <SegmentedItem value="open">{t('Open')}</SegmentedItem>
              <SegmentedItem value="closed">{t('Closed')}</SegmentedItem>
              <SegmentedItem value="all">{t('All')}</SegmentedItem>
            </SegmentedControl>
          </>
        }
        actions={
          <>
            <span className="truncate text-caption text-(--text-3)">
              {t('Assigned to you, mentioning you or in your projects')}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t('Refresh issues')}
              title={t('Refresh')}
              disabled={refreshing}
              onClick={() => void refresh()}
            >
              <RefreshCw size={14} className={refreshing ? 'animate-spin motion-reduce:animate-none' : undefined} />
            </Button>
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <section
          aria-label={t('Issues')}
          className="flex min-h-0 w-[min(620px,50%)] min-w-[360px] flex-none flex-col border-r border-(--line)"
        >
          <div className="flex h-11 flex-none items-center gap-1.5 border-b border-(--line) pr-3 pl-5">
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
            <span className="ml-auto flex-none text-caption text-(--text-3) tabular-nums">
              {state === 'open'
                ? t('{0} open', { '0': shown.length })
                : state === 'closed'
                  ? t('{0} closed', { '0': shown.length })
                  : t('{0} issues', { '0': shown.length })}
            </span>
          </div>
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
            {loading && !shown.length && <ContentSkeleton />}
            {groups.map((group) => (
              <section key={group.tracker} aria-label={trackerName(group.tracker)} className="flex flex-col">
                <h2 className="m-0 flex h-8 items-center gap-1.5 px-2 pt-2 text-caption font-medium text-muted-foreground">
                  <TrackerMark tracker={group.tracker} />
                  {trackerName(group.tracker)}
                  <span className="font-normal text-(--text-3) tabular-nums">{group.rows.length}</span>
                </h2>
                {group.rows.map(row)}
              </section>
            ))}
            {!loading && !shown.length && (
              <p className="m-0 px-2 py-3 text-caption text-muted-foreground">
                {state === 'open' ? t('No open issues') : state === 'closed' ? t('No closed issues') : t('No issues')}
              </p>
            )}
            {noTracker && <ConnectTrackers />}
          </div>
        </section>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]">
          {open ? (
            <IssueView
              key={open.issue.url}
              row={open}
              trackerName={trackerName(open.issue.tracker)}
              hostName={hostName(open.host)}
              source={sourceOf(open.host)}
            />
          ) : (
            <SectionEmpty
              icon={<CircleDot />}
              title={shown.length ? t('Choose an issue') : t('No issues here')}
              detail={t('Issues assigned to you, mentioning you or in your projects are listed here.')}
            />
          )}
        </div>
      </div>
    </div>
  )
}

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
      <Button size="sm" variant="outline" onClick={() => reviewPluginInstall(BUILT_IN_CONNECTOR_INDEX, 'jira')}>
        <BrandIcon brand="atlassian" size={12} />
        {t('Sign in to Jira')}
      </Button>
      <Button size="sm" variant="outline" onClick={() => reviewPluginInstall(BUILT_IN_CONNECTOR_INDEX, 'linear')}>
        <BrandIcon brand="linear" size={12} />
        {t('Sign in to Linear')}
      </Button>
    </div>
  )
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
      <header className="flex flex-col gap-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption text-(--text-3)">
          <TrackerMark tracker={issue.tracker} />
          <span title={trackerName}>{issue.key}</span>
          <span aria-hidden="true">·</span>
          {issue.state === 'closed' && <span>{t('Closed')}</span>}
          {issue.status && <span>{issue.status}</span>}
          {issue.assignedToMe && <YoursTag />}
          {row.projectName && (
            <>
              <span aria-hidden="true">·</span>
              <span>{row.projectName}</span>
            </>
          )}
          {hostName && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <DeviceIcon name={hostName} size={12} />
                {hostName}
              </span>
            </>
          )}
          {issue.updatedAt > 0 && (
            <span className="ml-auto tabular-nums">{t('Updated {0}', { '0': timeAgo(issue.updatedAt) })}</span>
          )}
        </div>
        <h1 className="m-0 text-heading leading-snug font-semibold tracking-[-0.01em] text-foreground">
          {issue.title}
        </h1>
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
        <Button
          variant="outline"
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
              tooltip={t('Open thread')}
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
                    <StageWord stage={listed.stage} yours={listed.pr.group === 'mine'} />
                  ) : pr.state !== 'open' ? (
                    <StageWord stage={pr.state} />
                  ) : undefined
                }
                tooltip={pr.title}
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
