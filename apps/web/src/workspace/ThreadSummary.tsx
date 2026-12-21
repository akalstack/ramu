import { useEffect, useMemo, useRef, useState } from 'react'
import { pullRequestStage, threadSummary } from '@ramu/shared/chat/threadSummary'
import { capSources } from '@ramu/shared/chat/threadSources'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Row, Section } from './summaryParts'
import { OverlayScrollArea } from '@/components/overlay-scroll-area'
import { Pill, type Tone } from '@/components/tone'
import { GitBranch, GitPullRequest, ListChecks, Plug, Plus, Sparkles, Workflow } from '@/icons'
import { isConversation } from '@ramu/shared/chat/conversations'
import { useViewOnly } from '../composer/useViewOnly'
import { CommitPushButton } from '../git/CommitPushButton'
import { showPullRequest } from '../git/PullRequestsPage'
import { useGitChangeCount, useGitChanges } from '../git/useGitChangeCount'
import { formatLocale, t, useLanguage } from '../i18n'
import { openChanges, openSources } from './panelOpen'
import { summarySlotRefs } from './summarySlot'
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

/** The summary beside the chat: what the thread runs on, what it changed, the threads it started and what it drew on. */
export function SummaryPane({ taskId, overlay = false }: { taskId: string; overlay?: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const viewOnly = useViewOnly()
  const groups = useSourceGroups(taskId)
  const capped = useMemo(() => capSources(groups ?? []), [groups])
  const [sourcesOpen, setSourcesOpen] = useState(true)
  const task = ws.task(taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(taskId, bindings, true)
  const summary = useMemo(() => threadSummary(taskId, ws.tasks, (entry) => entry.goalState), [taskId, ws.tasks])
  const threadLine = summary.parts.map((part) => t(part.text, part.values)).join(' · ')
  const openAll = () => {
    setSummaryPane(false)
    openSources(ws, taskId)
  }
  const addSource = () => {
    setSummaryPane(false)
    window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'connectors' } }))
  }
  const pullRequest = task?.pullRequest
  const project = ws.projectOf(taskId)
  const branch = changes.branch ?? task?.branch
  const lines = changes.added > 0 || changes.removed > 0
  const hasSources = !!groups && groups.length > 0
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
        <OverlayScrollArea className="min-h-0" contentClassName="flex flex-col gap-3 px-2 py-3">
          {/* The thread's agent, goal and origin are drawn here by the chat, which holds their state (see summarySlot). */}
          <Section label={t('Agent')} bodyRef={summarySlotRefs.agent} />
          <Section label={t('Agents')} bodyRef={summarySlotRefs.agents} />
          <Section
            label={t('Goal')}
            bodyRef={summarySlotRefs.goal}
            bodyClassName="[&_.goal-chip]:w-full [&_.goal-chip]:justify-start [&_.goal-chip_>_svg:last-child]:ml-auto"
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
                  <Pill className="ml-auto" tone={STAGE_TONE[pullRequestStage(pullRequest)] ?? 'neutral'}>
                    {t(pullRequestStage(pullRequest))}
                  </Pill>
                </Row>
              )}
              {!task || isConversation(task) || viewOnly ? null : <CommitPushButton taskId={taskId} summary />}
            </Section>
          )}
          {summary.total > 0 && (
            <Section label={t('Started threads')}>
              <p className="m-0 flex h-8 items-center gap-2.5 px-2 text-[length:var(--font-chat)]">
                <Workflow size={16} className="flex-none text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 truncate tabular-nums">{threadLine}</span>
              </p>
            </Section>
          )}
          <Section label={t('Origin')} bodyRef={summarySlotRefs.origin} />
          {!groups ? null : !hasSources ? (
            // Nothing used yet: no section, just the way to add one.
            <div className="flex flex-col">
              <Row icon={<Plus />} onClick={addSource}>
                <span className="min-w-0 truncate text-muted-foreground">{t('Add a source')}</span>
              </Row>
            </div>
          ) : (
            <Section
              label={t('Sources')}
              collapsed={!sourcesOpen}
              onToggle={() => setSourcesOpen((open) => !open)}
              action={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  className="text-muted-foreground"
                  aria-label={t('Add a source')}
                  title={t('Add a source')}
                  onClick={addSource}
                >
                  <Plus />
                </Button>
              }
            >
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
            </Section>
          )}
        </OverlayScrollArea>
      </div>
    </aside>
  )
}

const STAGE_TONE: Record<string, Tone> = { Open: 'ok', Merged: 'accent', Closed: 'bad', Draft: 'neutral' }
