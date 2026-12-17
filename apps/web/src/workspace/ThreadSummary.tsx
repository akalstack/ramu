import { useEffect, useMemo, useRef, type ReactNode } from 'react'
import { pullRequestStage, threadSummary } from '@ramu/shared/chat/threadSummary'
import { capSources } from '@ramu/shared/chat/threadSources'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { GitBranch, GitPullRequest, ListChecks, Plug, Plus, Sparkles, Workflow } from '@/icons'
import { showPullRequest } from '../git/PullRequestsPage'
import { useGitChangeCount, useGitChanges } from '../git/useGitChangeCount'
import { formatLocale, t, useLanguage } from '../i18n'
import { openChanges, openSources } from './panelOpen'
import { setSummarySlot } from './summarySlot'
import { useSourceGroups } from './useSourceCalls'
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
  const groups = useSourceGroups(taskId)
  const capped = useMemo(() => capSources(groups ?? []), [groups])
  const task = ws.task(taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(taskId, bindings, true)
  const summary = useMemo(() => threadSummary(taskId, ws.tasks, (entry) => entry.goalState), [taskId, ws.tasks])
  const threadLine = summary.parts.map((part) => t(part.text, part.values)).join(' · ')
  const openAll = () => {
    setSummaryPane(false)
    openSources(ws, taskId)
  }
  const pullRequest = task?.pullRequest
  const project = ws.projectOf(taskId)
  const branch = changes.branch ?? task?.branch
  const lines = changes.added > 0 || changes.removed > 0
  return (
    // The chat gives it a column; the card itself floats in it at the top, as the popover did, and is only as tall as it needs.
    <aside
      className={cn(
        'summary-pane flex h-full w-[332px] flex-none flex-col items-stretch min-h-0 pb-2 pt-1 pr-2',
        overlay && 'pointer-events-none absolute inset-y-0 top-(--pane-bar-h,0px) right-0 z-10',
      )}
      aria-label={t('Thread summary')}
    >
      <div className="pointer-events-auto flex min-h-0 max-h-full flex-col rounded-(--radius-m) bg-popover text-popover-foreground ring-1 ring-foreground/10 shadow-md">
        <OverlayScrollArea className="min-h-0" contentClassName="px-2 py-2">
          {/* The thread's agent, usage, goal, origin, commit and push and the like, drawn here by the chat (see summarySlot). */}
          <div ref={setSummarySlot} className="summary-controls flex flex-col empty:hidden" />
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
              <p className="m-0 flex items-center gap-2.5 px-2 py-2 text-[length:var(--font-chat)]">
                <Workflow size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 truncate tabular-nums">{threadLine}</span>
              </p>
            </Section>
          )}
          <Section
            label={t('Sources')}
            action={
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-5 text-muted-foreground"
                aria-label={t('Add a source')}
                title={t('Add a source')}
                onClick={() => {
                  setSummaryPane(false)
                  window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'connectors' } }))
                }}
              >
                <Plus />
              </Button>
            }
          >
            {!groups ? (
              <p className="m-0 px-2 py-1.5 text-caption text-muted-foreground">{t('Loading…')}</p>
            ) : groups.length === 0 ? (
              <p className="m-0 px-2 py-1.5 text-caption text-muted-foreground">{t('No sources used yet')}</p>
            ) : (
              <>
                {capped.shown.map((group) => (
                  <Row key={group.key} icon={group.kind === 'skill' ? <Sparkles /> : <Plug />} onClick={openAll}>
                    <span className="min-w-0 truncate">{group.kind === 'skill' ? t('Skills') : group.label}</span>
                    <span
                      className="ml-auto flex-none tabular-nums text-muted-foreground"
                      aria-label={t('{0} calls', { '0': group.count })}
                    >
                      {group.count}
                    </span>
                  </Row>
                ))}
                {capped.hidden > 0 && (
                  <Row icon={<span className="size-4" aria-hidden="true" />} onClick={openAll}>
                    <span className="text-muted-foreground">{t('View all')}</span>
                  </Row>
                )}
              </>
            )}
          </Section>
        </OverlayScrollArea>
      </div>
    </aside>
  )
}

/** A titled group in the card. One whose content is empty (a goal this thread does not have) is not drawn. */
export function Section({ label, action, children }: { label: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-label={label} className="flex flex-col py-1 [&:not(:has(.section-body_>_*))]:hidden">
      <div className="flex items-center justify-between pr-1">
        <h3 className="m-0 px-2 pt-2 pb-1 text-caption font-medium text-muted-foreground">{label}</h3>
        {action}
      </div>
      <div className="section-body flex flex-col items-stretch gap-0.5 [&_>_.header-fit]:self-start [&_>_*]:max-w-full">
        {children}
      </div>
    </section>
  )
}

export function Row({
  icon,
  onClick,
  pressed,
  children,
}: {
  icon: ReactNode
  onClick: () => void
  /** Set for a row that toggles something open beside the chat. */
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <Button
      variant="ghost"
      aria-pressed={pressed}
      className="h-9 w-full justify-start gap-2.5 px-2 text-[length:var(--font-chat)] font-normal [&_svg]:size-4 [&_svg]:text-muted-foreground"
      onClick={onClick}
    >
      {icon}
      {children}
    </Button>
  )
}
