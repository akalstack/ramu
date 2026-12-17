import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { pullRequestStage, threadSummary } from '@ramu/shared/chat/threadSummary'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Blocks, GitBranch, GitPullRequest, ListChecks, Plug, Sparkles, Workflow } from '@/icons'
import { showPullRequest } from '../git/PullRequestsPage'
import { useGitChangeCount, useGitChanges } from '../git/useGitChangeCount'
import { formatLocale, t, useLanguage } from '../i18n'
import { useHost } from './HostProvider'
import { openChanges } from './panelOpen'
import { setSummarySlot } from './summarySlot'
import { setSummaryPane, useSummaryPane } from './summaryPane'
import { useWorkspace } from './workspace'

/**
 * The summary's button in the title bar. The summary itself docks beside the chat like the workspace panel, and steps
 * aside when that panel opens, which shows the same things in full; the button brings it back.
 */
export function ThreadSummary({ taskId, panelOpen }: { taskId: string; panelOpen: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const open = useSummaryPane()
  const needsYou = useMemo(
    () => threadSummary(taskId, ws.tasks, (entry) => entry.goalState).needsYou,
    [taskId, ws.tasks],
  )
  const task = ws.task(taskId)
  // Quiet marks for what the closed card holds: a running goal, changes not yet committed.
  const bindings = (ws.bindings[taskId] ?? []).filter((binding) => !binding.folderOnly)
  const uncommitted = useGitChangeCount(taskId, bindings) > 0
  const goalRunning = task?.goalState?.status === 'active'
  const wasOpen = useRef(panelOpen)
  useEffect(() => {
    if (panelOpen && !wasOpen.current) setSummaryPane(false)
    wasOpen.current = panelOpen
  }, [panelOpen])
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className="ghost relative bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
      aria-label={t('Thread summary')}
      title={t('Thread summary')}
      aria-expanded={open}
      onClick={() => setSummaryPane(!open)}
    >
      <ListChecks data-icon="inline-start" />
      {needsYou ? (
        <span
          role="status"
          aria-label={t('A started thread needs you')}
          className="absolute right-[3px] bottom-[3px] size-1.5 rounded-full bg-need pointer-events-none"
        />
      ) : goalRunning || uncommitted ? (
        <span
          role="status"
          aria-label={goalRunning ? t('The goal is running') : t('Changes not committed')}
          className={cn(
            'absolute right-[3px] bottom-[3px] size-1.5 rounded-full pointer-events-none',
            goalRunning ? '[background:var(--run)]' : 'bg-muted-foreground',
          )}
        />
      ) : null}
    </Button>
  )
}

/** The summary beside the chat: what the thread changed, the threads it started and what it drew on. */
export function SummaryPane({ taskId, overlay = false }: { taskId: string; overlay?: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [sources, setSources] = useState<ThreadSources | null>(null)
  const task = ws.task(taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(taskId, bindings, true)
  const summary = useMemo(() => threadSummary(taskId, ws.tasks, (entry) => entry.goalState), [taskId, ws.tasks])
  const threadLine = summary.parts.map((part) => t(part.text, part.values)).join(' · ')
  useEffect(() => {
    let disposed = false
    void invoke('agent.sources', taskId).then(
      (value) => !disposed && setSources(value),
      () => !disposed && setSources({ connectors: [], skills: [] }),
    )
    return () => {
      disposed = true
    }
  }, [invoke, taskId])
  const pullRequest = task?.pullRequest
  const project = ws.projectOf(taskId)
  const branch = changes.branch ?? task?.branch
  const lines = changes.added > 0 || changes.removed > 0
  return (
    // The chat gives it a column; the card itself floats in it at the top, as the popover did, and is only as tall as it needs.
    <aside
      className={cn(
        'summary-pane flex h-full w-[332px] flex-none flex-col items-stretch min-h-0 py-2 pr-2',
        overlay && 'pointer-events-none absolute inset-y-0 right-0 z-10',
      )}
      aria-label={t('Thread summary')}
    >
      <div className="pointer-events-auto flex min-h-0 max-h-full flex-col rounded-(--radius-m) bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-md">
        <header className="flex h-10 flex-none items-center px-3">
          <h2 className="m-0 text-control font-medium">{t('Thread summary')}</h2>
        </header>
        <OverlayScrollArea className="min-h-0" contentClassName="px-1.5 pb-2">
          {/* The thread's goal, origin, commit and push and the like, drawn here by the chat (see summarySlot). */}
          <div
            ref={setSummarySlot}
            className="summary-controls flex flex-col items-start gap-1 px-1 py-1 empty:hidden [&:not(:empty)]:mb-1 [&:not(:empty)]:border-b [&:not(:empty)]:border-(--line) [&_>_*]:max-w-full"
          />
          {(bindings.length > 0 || pullRequest) && (
            <Section label={t('Changes')}>
              <Row
                icon={<GitBranch />}
                onClick={() => {
                  setSummaryPane(false)
                  openChanges(ws, taskId, changes.statuses)
                }}
              >
                <span className="min-w-0 truncate">
                  {[project?.name, branch].filter(Boolean).join(' · ') || t('No repository')}
                </span>
                {lines ? (
                  <span
                    className="ml-auto inline-flex flex-none gap-1 tabular-nums"
                    aria-label={t('{0} lines added, {1} lines removed', { '0': changes.added, '1': changes.removed })}
                  >
                    <span className="text-ok">+{changes.added.toLocaleString(formatLocale())}</span>
                    <span className="text-bad">−{changes.removed.toLocaleString(formatLocale())}</span>
                  </span>
                ) : (
                  <span className="ml-auto flex-none text-muted-foreground">{t('No changes')}</span>
                )}
              </Row>
              {pullRequest && (
                <Row
                  icon={<GitPullRequest />}
                  onClick={() => {
                    setSummaryPane(false)
                    showPullRequest(ws, pullRequest.url, false)
                  }}
                >
                  <span className="min-w-0 truncate">
                    #{pullRequest.number} {pullRequest.title}
                  </span>
                  <span className="ml-auto flex-none text-muted-foreground">{t(pullRequestStage(pullRequest))}</span>
                </Row>
              )}
            </Section>
          )}
          {summary.total > 0 && (
            <Section label={t('Started threads')}>
              <p className="m-0 flex items-center gap-2 px-2 py-1.5 text-control">
                <Workflow size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 truncate tabular-nums">{threadLine}</span>
              </p>
            </Section>
          )}
          <Section label={t('Sources')}>
            {!sources ? (
              <p className="m-0 px-2 py-1.5 text-caption text-muted-foreground">{t('Loading…')}</p>
            ) : sources.connectors.length + sources.skills.length === 0 ? (
              <p className="m-0 px-2 py-1.5 text-caption text-muted-foreground">
                {t('No connectors or skills used yet')}
              </p>
            ) : (
              <ul className="m-0 list-none p-0">
                {sources.connectors.map((name) => (
                  <li key={`connector:${name}`} className="flex items-center gap-2 px-2 py-1.5 text-control">
                    <Plug size={14} className="flex-none text-muted-foreground" aria-label={t('Connector')} />
                    <span className="min-w-0 truncate">{name}</span>
                  </li>
                ))}
                {sources.skills.map((name) => (
                  <li key={`skill:${name}`} className="flex items-center gap-2 px-2 py-1.5 text-control">
                    <Sparkles size={14} className="flex-none text-muted-foreground" aria-label={t('Skill')} />
                    <span className="min-w-0 truncate">{name}</span>
                  </li>
                ))}
              </ul>
            )}
            <Row
              icon={<Blocks />}
              onClick={() => {
                setSummaryPane(false)
                window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'connectors' } }))
              }}
            >
              <span className="text-muted-foreground">{t('All connectors and skills')}</span>
            </Row>
          </Section>
        </OverlayScrollArea>
      </div>
    </aside>
  )
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col py-1 [&+&]:border-t [&+&]:border-(--line)">
      <h3 className="m-0 px-2 pt-1 pb-0.5 text-caption font-normal text-muted-foreground">{label}</h3>
      {children}
    </section>
  )
}

function Row({ icon, onClick, children }: { icon: ReactNode; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full justify-start gap-2 px-2 font-normal [&_svg]:text-muted-foreground"
      onClick={onClick}
    >
      {icon}
      {children}
    </Button>
  )
}
