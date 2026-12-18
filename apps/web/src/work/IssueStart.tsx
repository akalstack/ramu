import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IssueRow } from '@ramu/shared/issues'
import { statusKind, threadStatus } from '@ramu/shared/chat/threadStatus'
import { ChevronRight, FolderDown, GitBranch, SquareArrowOutUpRight } from '@/icons'
import { cn } from 'cn'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { SplitButton } from '@/components/split-button'
import { StatusGlyph } from '@/components/status-glyph'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import type { MenuEntry } from '../Menu'
import { copyText } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { newThreadFromIssue } from '../NewThread'
import { queryInvokerFor } from '../git/hostQuery'
import { ipcQueryKeyOn } from '../dataQueries'
import { useHostSelection } from '../workspace/HostSelection'
import { useAddProject } from '../workspace/addProject'
import type { HostThreads } from './hostThreads'
import { briefText, issueRepository, planFirstPrompt, startTarget, startedThread } from './startBrief'

/**
 * Starting a thread from an issue: the host's brief (or the person's edit of it) goes into a new thread's box, nothing
 * is sent. `planFirst` adds a line asking for a plan before any change.
 */
export function useStartFromIssue(row: IssueRow, source: HostThreads | undefined) {
  const { select } = useHostSelection()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const target = startTarget(row.projectId, source?.projects ?? [])
  const start = async (projectId: string, options: { planFirst?: boolean; edited?: string | null } = {}) => {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      const brief = options.edited ?? (await queryInvokerFor(row.host)('issues.brief', row.issue.id)).prompt
      newThreadFromIssue({
        id: row.issue.id,
        prompt: options.planFirst ? planFirstPrompt(brief) : brief,
        host: row.host,
        projectId,
      })
      select(row.host, { kind: 'new', projectId })
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }
  const copyPrompt = async (edited?: string | null) => {
    setError(null)
    try {
      const brief = edited ?? briefText((await queryInvokerFor(row.host)('issues.brief', row.issue.id)).prompt)
      await copyText(brief)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return { ...target, start, copyPrompt, error, busy }
}

/** The quiet icon on an issue row: shown on hover, always on the selected row. */
export function IssueRowStart({
  row,
  source,
  online,
  selected,
}: {
  row: IssueRow
  source: HostThreads | undefined
  online: boolean
  selected: boolean
}) {
  useLanguage()
  const { home, start, busy } = useStartFromIssue(row, source)
  const label = !online ? t('Offline') : home ? t('Start thread') : t('This host has no project to start it in')
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={t('Start thread')}
      title={label}
      disabled={!online || !home || busy}
      aria-busy={busy}
      className={cn(
        'absolute right-1.5 bottom-1.5 bg-background opacity-0 [transition:opacity_0.12s_var(--ease)] group-focus-within/issue:opacity-100 group-hover/issue:opacity-100 [@media(hover:none)]:opacity-100',
        selected && 'opacity-100',
      )}
      onClick={() => home && void start(home.id)}
    >
      <GitBranch size={13} aria-hidden />
    </Button>
  )
}

/** The brief a thread starts with, as text the person can read and change before it goes into the new thread. */
function Brief({
  row,
  draft,
  setDraft,
  onSubmit,
}: {
  row: IssueRow
  draft: string | null
  setDraft: (text: string | null) => void
  onSubmit: () => void
}) {
  const [open, setOpen] = useState(false)
  const brief = useQuery({
    queryKey: ipcQueryKeyOn(row.host, 'issues.brief', row.issue.id),
    queryFn: () => queryInvokerFor(row.host)('issues.brief', row.issue.id),
    enabled: open,
    staleTime: 60_000,
    retry: false,
  })
  const text = draft ?? (brief.data ? briefText(brief.data.prompt) : '')
  return (
    <section className="flex flex-col gap-1.5" aria-label={t('Brief')}>
      <Button
        variant="ghost"
        size="xs"
        className="w-fit text-(--text-3)"
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
      >
        <ChevronRight size={12} aria-hidden className={cn('transition-transform', open && 'rotate-90')} />
        {t('Brief')}
        {draft !== null && <span className="text-(--text-3)">· {t('edited')}</span>}
      </Button>
      {open &&
        (brief.isError ? (
          <p role="alert" className="m-0 text-caption text-bad">
            {errorText(brief.error)}
          </p>
        ) : (
          <>
            <Textarea
              aria-label={t('Brief')}
              value={text}
              disabled={!brief.data && draft === null}
              rows={8}
              className="font-mono text-caption"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault()
                  onSubmit()
                }
              }}
            />
            <p className="m-0 text-caption text-(--text-3)">
              {t('This is what the new thread starts with. Nothing is sent until you send it there.')}
            </p>
          </>
        ))}
    </section>
  )
}

/**
 * The issue's one primary action. Start thread opens a new thread in the issue's project with the brief written; the
 * chevron holds the other projects, plan first, and Copy prompt. Once a thread exists the button opens it instead, with
 * where it stands, so a second one is not started by accident.
 */
export function IssueStart({
  row,
  source,
  online,
  hostName,
}: {
  row: IssueRow
  source: HostThreads | undefined
  online: boolean
  hostName: string
}) {
  useLanguage()
  const { select } = useHostSelection()
  const addProject = useAddProject(row.host)
  const { home, others, start, copyPrompt, error, busy } = useStartFromIssue(row, source)
  const [draft, setDraft] = useState<string | null>(null)
  const { issue } = row
  const repository = issueRepository(issue)
  const done = (taskId: string) => !!source?.tasks.find((entry) => entry.id === taskId)?.doneAt
  const thread = startedThread(issue.threads, done)
  const task = thread ? source?.tasks.find((entry) => entry.id === thread.taskId) : undefined
  const status = task ? threadStatus(task, false) : null
  const openPull = issue.pullRequests.find((pr) => pr.state === 'open')
  // Start with the edited brief only when the person changed it.
  const go = (projectId: string, planFirst = false) => void start(projectId, { planFirst, edited: draft })
  const inProject = (name: string): ReactNode => (
    <>
      {t('Start thread in {0}', { '0': name })}
      <span className="ml-1.5 text-(--text-3)">{t('on {0}', { '0': hostName })}</span>
    </>
  )
  const items: MenuEntry[] = [
    ...(home && online
      ? [
          {
            key: 'home',
            label: inProject(home.name),
            title: t('Starts it in {0} on {1}', { '0': home.name, '1': hostName }),
            onSelect: () => go(home.id),
          },
          { key: 'plan', label: t('Start with plan first'), onSelect: () => go(home.id, true) },
        ]
      : []),
    ...(!home && repository
      ? [
          {
            key: 'clone',
            label: t('Clone {0} as a project', { '0': repository }),
            onSelect: () => void addProject.cloneProject(repository),
          },
        ]
      : []),
    ...(!home && !repository ? [{ key: 'add', label: t('Add project…'), onSelect: () => void addProject.add() }] : []),
    ...(online && others.length
      ? [
          { key: 'sep-projects', separator: true as const },
          { key: 'heading-projects', heading: t('Other projects') },
          ...others.map((entry) => ({
            key: entry.id,
            label: t('Start thread in {0}', { '0': entry.name }),
            onSelect: () => go(entry.id),
          })),
        ]
      : []),
    { key: 'sep-copy', separator: true as const },
    {
      key: 'copy',
      label: t('Copy prompt'),
      onSelect: () => void copyPrompt(draft).catch((e) => notifyError(errorText(e), 'Issues')),
    },
  ]
  const startLabel = !online
    ? t('Offline')
    : home
      ? t('Starts it in {0} on {1}', { '0': home.name, '1': hostName })
      : t('This host has no project to start it in')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2.5">
        {thread ? (
          <SplitButton
            variant="secondary"
            title={thread.title}
            onClick={() => select(row.host, { kind: 'task', taskId: thread.taskId })}
            menuLabel={t('More ways to start')}
            items={[
              {
                key: 'another',
                label: t('Start another thread'),
                disabled: !home || !online,
                onSelect: () => home && go(home.id),
              },
              ...items.slice(items.findIndex((entry) => entry.key === 'sep-copy')),
            ]}
          >
            <SquareArrowOutUpRight size={14} aria-hidden />
            {t('Open thread')}
          </SplitButton>
        ) : (
          <SplitButton
            disabled={!online || !home || busy}
            title={startLabel}
            onClick={() => home && go(home.id)}
            menuLabel={t('More ways to start')}
            items={items}
          >
            <GitBranch size={14} aria-hidden />
            {t('Start thread')}
          </SplitButton>
        )}
        {thread && (
          <span className="inline-flex items-center gap-1.5 text-caption text-muted-foreground" aria-live="polite">
            <StatusGlyph status={status ? statusKind(status) : task?.doneAt ? 'done' : 'idle'} size={12} />
            {status ? t(status.short) : task?.doneAt ? t('Done') : t('Stopped')}
            {openPull && <span className="tabular-nums">· {t('PR #{0}', { '0': openPull.number })}</span>}
          </span>
        )}
        {!online && <span className="text-caption text-(--text-3)">{t('Offline')}</span>}
        {!thread && !home && repository && online && (
          <Button
            variant="secondary"
            disabled={addProject.busy}
            title={t('Clone it into a folder on the host and add it as a project')}
            onClick={() => void addProject.cloneProject(repository)}
          >
            <FolderDown size={14} aria-hidden />
            {t('Clone {0} as a project', { '0': repository })}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="m-0 text-caption text-bad">
          {error}
        </p>
      )}
      <Brief row={row} draft={draft} setDraft={setDraft} onSubmit={() => online && home && !busy && go(home.id)} />
    </div>
  )
}
