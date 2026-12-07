import type { ReactNode } from 'react'
import { NO_PROJECT, type Computer } from '@ramu/shared/types'
import { workSummary, type WorkSummaryRow } from '@ramu/shared/threadList'
import { needsYouThreadKeys } from '@ramu/shared/countBadges'
import { pullRequestNeedsYou } from '@ramu/shared/pullRequests'
import { CircleAlert, CircleX, FolderOpen, GitPullRequest, LoaderCircle, SquarePen } from '@/icons'
import { RowButton } from '@/components/row-button'
import { PageHeader } from '@/components/page-header'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { setHostScope, useComputers, useScopedHosts } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { useHostThreads, type HostThreads } from './hostThreads'
import { WorkLive } from '../live/WorkLive'
import { PinnedArtifacts } from './PinnedArtifacts'
import { PendingThreadsSection } from '../composer/WaitingThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { showPullRequest, useOpenPullRequestRows } from '../git/PullRequestsPage'
import { setThreadFilters, useThreadFilters } from '../sidebar/threadFilters'
import { Button } from '@/components/desktop-button'
import { projectToOpen } from './projectHost'
import { projectLabel } from '../sidebar/ThreadFilterBar'

/** How many waiting pull requests the overview lists before pointing to Pull requests. */
const PULL_REQUEST_LIMIT = 5

function Heading({ children }: { children: ReactNode }) {
  return <h3 className="m-0 px-2 text-caption font-medium text-muted-foreground">{children}</h3>
}

/**
 * The Threads section's center with no thread open: what is going on rather than another list of threads, which
 * stays in the sidebar. Pinned pages as small live cards, live apps, pull requests waiting on the person that no thread on Needs you holds, and per host
 * (or per project, with one host) how many threads are working, waiting or failed, each opening the list filtered to
 * it. Opening a thread replaces it.
 */
export function WorkOverview() {
  useLanguage()
  const ws = useWorkspace()
  const computers = useComputers()?.computers ?? []
  const sources = useHostThreads(useScopedHosts())
  const many = computers.length > 1
  const { project } = useThreadFilters()
  const { activeHost, select } = useHostSelection()
  // A project picked in the list's filter opens from here: its files, Git, pull requests, deploys and its own threads.
  const opening =
    project !== null && project !== NO_PROJECT
      ? projectToOpen(sources, project, activeHost, (id) =>
          computers.some((computer) => computer.id === id && computer.status === 'connected'),
        )
      : undefined
  const { model } = useNeedsYouModel({ everyHost: true })
  const held = needsYouThreadKeys(model)
  const pullRequests = useOpenPullRequestRows().filter(
    (row) =>
      pullRequestNeedsYou(row) &&
      !row.sources.some((source) => source.threads.some((thread) => held.has(`${source.host}:${thread.taskId}`))),
  )
  const summary = workSummary(sources, many ? 'host' : 'project')
  const name = (row: WorkSummaryRow) =>
    many ? (computers.find((computer) => computer.id === row.key)?.name ?? row.key) : projectLabel(row.key)
  const show = (row: WorkSummaryRow) => {
    if (many) {
      setThreadFilters({ status: 'active', project: null })
      setHostScope(row.key)
    } else setThreadFilters({ status: 'active', project: row.key })
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        title={t('Overview')}
        actions={
          <>
            {opening && (
              <Button
                variant="secondary"
                onClick={() => select(opening.host, { kind: 'project', projectId: opening.projectId })}
              >
                <FolderOpen size={14} aria-hidden />
                {t('Open project')}
              </Button>
            )}
            <NewThreadMenu sources={sources} computers={computers} />
          </>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-auto [scrollbar-gutter:stable]">
        <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-6 pt-5 pb-10">
          <PinnedArtifacts />
          {/* Threads started here while a host was away; each starts there once it is back. */}
          {sources.map((source) => (
            <PendingThreadsSection key={source.host} hostId={source.host} />
          ))}
          <WorkLive sources={sources} project={project} />
          {pullRequests.length > 0 && (
            <section className="flex flex-col gap-1" aria-label={t('Pull requests waiting on you')}>
              <Heading>{t('Pull requests waiting on you')}</Heading>
              {pullRequests.slice(0, PULL_REQUEST_LIMIT).map((row) => (
                <RowButton
                  key={row.pr.url}
                  className="min-h-11 items-center gap-2 rounded-(--radius-s) px-2 py-1 text-body hover:bg-accent"
                  onClick={() => showPullRequest(ws, row.pr.url, false)}
                >
                  <GitPullRequest size={14} className="flex-none text-muted-foreground" aria-hidden />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-foreground">{row.pr.title}</span>
                    <span className="truncate text-caption text-muted-foreground">{row.repoName}</span>
                  </span>
                </RowButton>
              ))}
              {pullRequests.length > PULL_REQUEST_LIMIT && (
                <RowButton
                  className="min-h-8 px-2 text-caption text-muted-foreground hover:bg-accent"
                  onClick={() => ws.setSidebar('pulls')}
                >
                  {t('All {0} in Pull requests', { 0: pullRequests.length })}
                </RowButton>
              )}
            </section>
          )}
          <section className="flex flex-col gap-1" aria-label={many ? t('Hosts') : t('Projects')}>
            <Heading>{many ? t('Hosts') : t('Projects')}</Heading>
            {summary.length ? (
              summary.map((row) => (
                <RowButton
                  key={row.key}
                  className="min-h-9 items-center gap-3 rounded-(--radius-s) px-2 py-1 text-body hover:bg-accent"
                  title={t('Show its threads')}
                  onClick={() => show(row)}
                >
                  <span className="min-w-0 flex-1 truncate text-foreground">{name(row)}</span>
                  <Count icon={<LoaderCircle />} count={row.working} label={t('{0} working', { 0: row.working })} />
                  <Count
                    icon={<CircleAlert />}
                    count={row.waiting}
                    label={t('{0} waiting', { 0: row.waiting })}
                    className="text-need"
                  />
                  <Count
                    icon={<CircleX />}
                    count={row.failed}
                    label={t('{0} failed', { 0: row.failed })}
                    className="text-bad"
                  />
                </RowButton>
              ))
            ) : (
              <p className="m-0 px-2 text-caption text-muted-foreground">
                {t(
                  'Nothing is running or waiting. Threads you, Ramu, your routines and your channels start show in the list.',
                )}
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

function Count({
  icon,
  count,
  label,
  className,
}: {
  icon: ReactNode
  count: number
  label: string
  className?: string
}) {
  if (!count) return null
  return (
    <span
      className={`flex flex-none items-center gap-1 text-caption tabular-nums [&_svg]:size-3.5 ${className ?? 'text-muted-foreground'}`}
      title={label}
    >
      {icon}
      <span aria-hidden>{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

/** New thread in a chosen project, on the host the project is on, with no Ramu turn. */
function NewThreadMenu({ sources, computers }: { sources: HostThreads[]; computers: Computer[] }) {
  useLanguage()
  const { activeHost, select } = useHostSelection()
  const many = computers.length > 1
  const reachable = (id: string) => computers.find((computer) => computer.id === id)?.status === 'connected'
  const items: MenuEntry[] = [
    ...sources.flatMap((source): MenuEntry[] =>
      source.projects.length && reachable(source.host)
        ? [
            ...(many
              ? [
                  {
                    key: `heading:${source.host}`,
                    heading: computers.find((computer) => computer.id === source.host)?.name ?? source.host,
                  },
                ]
              : []),
            ...source.projects.map((entry) => ({
              key: `${source.host}:${entry.id}`,
              label: entry.name,
              onSelect: () => select(source.host, { kind: 'new', projectId: entry.id }),
            })),
          ]
        : [],
    ),
    { key: 'separator', separator: true },
    {
      key: 'none',
      label: t('No project'),
      onSelect: () => select(activeHost, { kind: 'new', projectId: NO_PROJECT }),
    },
  ]
  return (
    <Menu
      standard
      label={t('New thread')}
      align="end"
      items={items}
      menuClassName="max-h-[60vh] overflow-auto"
      className="flex min-h-[30px] items-center gap-2 rounded-(--radius-s) bg-fill px-2.5 text-control text-foreground hover:bg-fill-hover"
      icon={
        <>
          <SquarePen size={14} aria-hidden />
          {t('New thread')}
        </>
      }
    />
  )
}
