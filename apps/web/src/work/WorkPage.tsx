import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { NO_PROJECT, type Computer } from '@ramu/shared/types'
import { listedThreads } from '@ramu/shared/threadList'
import { groupByWork, workSummary } from '@ramu/shared/workGroups'
import { needsYouThreadKeys } from '@ramu/shared/countBadges'
import { pullRequestNeedsYou } from '@ramu/shared/pullRequests'
import { Briefcase, FolderOpen, Plus } from '@/icons'
import { PageHeader } from '@/components/page-header'
import { SearchField } from '@/components/search-field'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { Menu, type MenuEntry } from '../Menu'
import { useComputers, useScopedHosts } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'
import { useHostThreads, type HostThreads } from './hostThreads'
import { PendingThreadsSection } from '../composer/WaitingThreads'
import { useNeedsYouModel } from '../needs-you/useNeedsYou'
import { useOpenPullRequestRows } from '../git/PullRequestsPage'
import { ThreadFilterBar, ThreadStateTabs } from '../sidebar/ThreadFilterBar'
import { useThreadFilters } from '../sidebar/threadFilters'
import { projectToOpen } from './projectHost'
import { WorkList } from './WorkList'
import { StopIdleAgents, useHostFigures } from './hostFigures'
import { WorkLive } from '../live/WorkLive'

const EDITING = 'input, textarea, select, [contenteditable=""], [contenteditable="true"], .monaco-editor, .xterm'

/**
 * Work with no thread open: a summary of what runs, needs the person and waits, one list of every thread across the
 * page under one row of filters, and the hosts with their room, memory and disk beside it. It stays mounted while a
 * thread fills the pane (`shown` false), so going back finds its filters, search and scroll where they were.
 */
export function WorkPage({ shown }: { shown: boolean }) {
  useLanguage()
  const computers = useComputers()?.computers ?? []
  const sources = useHostThreads(useScopedHosts())
  const { project } = useThreadFilters()
  const { activeHost, select } = useHostSelection()
  const [query, setQuery] = useState('')
  const figures = useHostFigures(shown)
  // A project picked in the list's filter opens from here: its files, Git, pull requests, deploys and its own threads.
  const opening =
    project !== null && project !== NO_PROJECT
      ? projectToOpen(sources, project, activeHost, (id) =>
          computers.some((computer) => computer.id === id && computer.status === 'connected'),
        )
      : undefined
  // Pull requests waiting on the person that a thread on Needs you already holds are answered there.
  const { model } = useNeedsYouModel({ everyHost: true })
  const held = needsYouThreadKeys(model)
  const pullRequests = useOpenPullRequestRows().filter(
    (row) =>
      pullRequestNeedsYou(row) &&
      !row.sources.some((source) => source.threads.some((thread) => held.has(`${source.host}:${thread.taskId}`))),
  )
  const summary = workSummary(
    groupByWork(
      listedThreads(sources, { project: null }).active.map((entry) => entry.task),
      { goalOf: (task) => task.goalState },
    ),
  )
    .map((part) => t(part.text, part.values))
    .join(' · ')

  const scroller = useRef<HTMLDivElement>(null)
  const scrollTop = useRef(0)
  // A hidden element loses its scroll position, so the list puts back where it was when it shows again.
  useLayoutEffect(() => {
    if (shown && scroller.current) scroller.current.scrollTop = scrollTop.current
  }, [shown])
  const field = useRef<HTMLDivElement>(null)
  // `/` filters the list, as in a mail or issue list, when focus is not already in a field.
  useEffect(() => {
    if (!shown) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      if (document.activeElement?.closest(EDITING) || document.querySelector('[role="dialog"], [role="menu"]')) return
      event.preventDefault()
      field.current?.querySelector('input')?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [shown])

  return (
    <div className={shown ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}>
      <PageHeader
        title={
          <>
            <Briefcase size={16} className="flex-none text-muted-foreground" aria-hidden />
            <h1 className="m-0 flex-none text-body font-semibold text-foreground">{t('Work')}</h1>
            {summary && <span className="ml-1 min-w-0 truncate text-control text-muted-foreground">{summary}</span>}
          </>
        }
        tabs={<ThreadStateTabs />}
        actions={
          <>
            {opening && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => select(opening.host, { kind: 'project', projectId: opening.projectId })}
              >
                <FolderOpen size={14} aria-hidden />
                {t('Open project')}
              </Button>
            )}
            <StopIdleAgents figures={figures} />
            <NewThreadMenu sources={sources} computers={computers} />
          </>
        }
      />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-11 flex-none items-center gap-1.5 border-b border-(--line) px-5">
            {/* Search leads the bar, as on Pull requests and Artifacts; the filters follow it. */}
            <div ref={field} className="relative w-[200px] flex-none">
              <SearchField
                value={query}
                onChange={setQuery}
                label={t('Filter threads')}
                inputClassName="h-6! min-h-6! bg-transparent! text-caption! shadow-[inset_0_0_0_1px_var(--line)]"
              />
              {!query && (
                <kbd className="pointer-events-none absolute top-1/2 right-1.5 -translate-y-1/2" aria-hidden>
                  /
                </kbd>
              )}
            </div>
            <ThreadFilterBar />
          </div>
          <div
            ref={scroller}
            onScroll={(event) => {
              scrollTop.current = event.currentTarget.scrollTop
            }}
            className="min-h-0 flex-1 overflow-y-auto px-3 pt-1 pb-3 [scrollbar-gutter:stable]"
          >
            {/* Threads started here while a host was away; each starts there once it is back. */}
            {sources.map((source) => (
              <PendingThreadsSection key={source.host} hostId={source.host} />
            ))}
            <WorkList query={query} pullRequests={pullRequests} />
            <WorkLive sources={sources} project={null} />
          </div>
        </div>
      </div>
    </div>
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
      // The mockup's small secondary button, as New routine is: cn keeps a text size only written as a length.
      className="flex h-6 min-h-6 items-center gap-1.5 rounded-(--radius-chip) bg-hover px-2 text-[length:var(--font-caption)] font-medium text-foreground hover:bg-fill-hover"
      icon={
        <>
          <Plus size={13} aria-hidden />
          {t('New thread')}
        </>
      }
    />
  )
}
