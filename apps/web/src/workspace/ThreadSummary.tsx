import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { startedCounts, startedGroup, startedSplit } from '@ramu/shared/chat/startedThreads'
import type { ThreadSources } from '@ramu/shared/chat/threadSources'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Blocks, GitBranch, GitPullRequest, ListChecks, Plug, Sparkles, Workflow } from '@/icons'
import { showPullRequest } from '../git/PullRequestsPage'
import { useGitChanges } from '../git/useGitChangeCount'
import { formatLocale, t, useLanguage } from '../i18n'
import { useHost } from './HostProvider'
import { openChanges } from './panelOpen'
import { useWorkspace } from './workspace'
import { threadsOf } from './workspaceModel'

/**
 * The thread's summary in the title bar: what it changed, the threads it started and what it drew on (connectors and
 * skills). It steps aside when the workspace panel opens, which shows the same things in full, and opens again on top.
 */
export function ThreadSummary({ taskId, panelOpen }: { taskId: string; panelOpen: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [open, setOpen] = useState(false)
  const [sources, setSources] = useState<ThreadSources | null>(null)
  const task = ws.task(taskId)
  const bindings = (ws.bindings[taskId] ?? []).filter((b) => b.setupState === 'ready' && !b.folderOnly)
  const changes = useGitChanges(open ? taskId : null, bindings, true)
  const started = useMemo(
    () => threadsOf(taskId, ws.tasks).map((task) => ({ task, group: startedGroup(task, task.goalState) })),
    [taskId, ws.tasks],
  )
  const unfinished = started.flatMap(({ group }) => (group === 'done' ? [] : [{ group }]))
  const done = started.length - unfinished.length
  const threadLine = [
    ...startedSplit(startedCounts(unfinished)).map((part) => t(part.text, part.values)),
    ...started.flatMap(({ task }) =>
      task.pullRequest?.state === 'open' ? [t('#{0} open', { 0: task.pullRequest.number })] : [],
    ),
    ...(done ? [t('{0} done', { 0: done })] : []),
  ].join(' · ')
  // Opening the panel puts the panel's own Changes in front; the summary closes rather than covering it.
  const wasOpen = useRef(panelOpen)
  useEffect(() => {
    if (panelOpen && !wasOpen.current) setOpen(false)
    wasOpen.current = panelOpen
  }, [panelOpen])
  useEffect(() => {
    if (!open) return
    let disposed = false
    void invoke('agent.sources', taskId).then(
      (value) => !disposed && setSources(value),
      () => !disposed && setSources({ connectors: [], skills: [] }),
    )
    return () => {
      disposed = true
    }
  }, [open, invoke, taskId])
  const needsYou = started.some((entry) => entry.group === 'needs-you')
  const pullRequest = task?.pullRequest
  const project = ws.projectOf(taskId)
  const branch = changes.branch ?? task?.branch
  const lines = changes.added > 0 || changes.removed > 0
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="ghost relative bg-transparent border-transparent text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:bg-hover icon p-0 size-(--action-size) flex-none justify-center"
            aria-label={t('Thread summary')}
            title={t('Thread summary')}
          />
        }
      >
        <ListChecks data-icon="inline-start" />
        {needsYou && (
          <span
            role="status"
            aria-label={t('A started thread needs you')}
            className="absolute right-[3px] bottom-[3px] size-1.5 rounded-full bg-need pointer-events-none"
          />
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[340px] gap-0 p-1.5">
        {(bindings.length > 0 || pullRequest) && (
          <Section label={t('Changes')}>
            <Row
              icon={<GitBranch />}
              onClick={() => {
                setOpen(false)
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
                  setOpen(false)
                  showPullRequest(ws, pullRequest.url, false)
                }}
              >
                <span className="min-w-0 truncate">
                  #{pullRequest.number} {pullRequest.title}
                </span>
                <span className="ml-auto flex-none text-muted-foreground">
                  {pullRequest.draft
                    ? t('Draft')
                    : pullRequest.state === 'open'
                      ? t('Open')
                      : pullRequest.state === 'merged'
                        ? t('Merged')
                        : t('Closed')}
                </span>
              </Row>
            )}
          </Section>
        )}
        {started.length > 0 && (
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
              setOpen(false)
              window.dispatchEvent(new CustomEvent('ramu:settings', { detail: { section: 'connectors' } }))
            }}
          >
            <span className="text-muted-foreground">{t('All connectors and skills')}</span>
          </Row>
        </Section>
      </PopoverContent>
    </Popover>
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
