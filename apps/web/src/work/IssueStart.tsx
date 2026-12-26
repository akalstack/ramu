import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IssueRow } from '@ramu/shared/issues'
import { FolderDown, FolderPlus, MessagesSquare, MoreHorizontal } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { afterMenuCloses, Menu, type MenuEntry } from '../Menu'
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

/** An issue row's own Start thread, in the row's `action` place; the opened issue has the whole choice. */
export function IssueRowStart({
  row,
  source,
  online,
}: {
  row: IssueRow
  source: HostThreads | undefined
  online: boolean
}) {
  useLanguage()
  const { home, start, busy } = useStartFromIssue(row, source)
  const label = !online ? t('Offline') : home ? t('Start thread') : t('This host has no repository to start it in')
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={t('Start thread')}
      title={label}
      disabled={!online || !home || busy}
      aria-busy={busy}
      onClick={() => home && void start(home.id)}
    >
      <MessagesSquare size={13} aria-hidden />
    </Button>
  )
}

/**
 * What the opened issue's header and its brief share: the draft of the brief, whether it is being edited, and the
 * actions, so the header's button and the brief's own start the same thread.
 */
export function useIssueStart(row: IssueRow, source: HostThreads | undefined, online: boolean) {
  const { home, others, start, copyPrompt, error, busy } = useStartFromIssue(row, source)
  const [draft, setDraft] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  return {
    home,
    others,
    error,
    busy,
    draft,
    setDraft,
    editing,
    edit: () => setEditing(true),
    discard: () => {
      setDraft(null)
      setEditing(false)
    },
    /** Starts with the edited brief only when the person changed it. */
    start: (projectId: string, planFirst = false) => {
      if (online) void start(projectId, { planFirst, edited: draft })
    },
    copy: () => void copyPrompt(draft).catch((e) => notifyError(errorText(e), 'Issues')),
  }
}

type IssueStarting = ReturnType<typeof useIssueStart>

/**
 * The issue's one action, in its header as on a pull request: Start thread opens a new thread in the issue's repository
 * with the brief written. Once a thread exists the button opens it instead, so a second one is not started by accident,
 * and a host without the repository offers to get it. The menu beside it holds every other way to start.
 */
export function IssueStart({
  row,
  source,
  online,
  hostName,
  starting,
  children,
}: {
  row: IssueRow
  source: HostThreads | undefined
  online: boolean
  hostName: string
  starting: IssueStarting
  /** What sits between the button and the menu: the link to the tracker. */
  children?: ReactNode
}) {
  useLanguage()
  const { select } = useHostSelection()
  const addProject = useAddProject(row.host)
  const { home, others, busy, start } = starting
  const { issue } = row
  const repository = issueRepository(issue)
  const done = (taskId: string) => !!source?.tasks.find((entry) => entry.id === taskId)?.doneAt
  const thread = startedThread(issue.threads, done)
  const items: MenuEntry[] = [
    ...(home && online
      ? [
          ...(thread ? [{ key: 'another', label: t('Start another thread'), onSelect: () => start(home.id) }] : []),
          { key: 'plan', label: t('Start with plan first'), onSelect: () => start(home.id, true) },
        ]
      : []),
    ...(online && (home || others.length)
      ? [{ key: 'edit', label: t('Edit brief…'), onSelect: () => afterMenuCloses(starting.edit) }]
      : []),
    { key: 'copy', label: t('Copy prompt'), onSelect: starting.copy },
    ...(online && others.length
      ? [
          { key: 'sep-projects', separator: true as const },
          { key: 'heading-projects', heading: t('Start in another repository') },
          ...others.map((entry) => ({ key: entry.id, label: entry.name, onSelect: () => start(entry.id) })),
        ]
      : []),
  ]
  return (
    <>
      {thread ? (
        <Button
          variant="secondary"
          title={thread.title}
          onClick={() => select(row.host, { kind: 'task', taskId: thread.taskId })}
        >
          <MessagesSquare aria-hidden />
          {t('Open thread')}
        </Button>
      ) : home || !online ? (
        <Button
          variant="secondary"
          disabled={!online || busy}
          title={online && home ? t('Starts it in {0} on {1}', { '0': home.name, '1': hostName }) : t('Offline')}
          onClick={() => home && start(home.id)}
        >
          <MessagesSquare aria-hidden />
          {t('Start thread')}
        </Button>
      ) : repository ? (
        <Button
          variant="secondary"
          disabled={addProject.busy}
          title={t('Clone {0} to this host', { '0': repository })}
          onClick={() => void addProject.cloneProject(repository)}
        >
          <FolderDown aria-hidden />
          {t('Clone repository')}
        </Button>
      ) : (
        <Button
          variant="secondary"
          disabled={addProject.busy}
          title={t('This host has no repository to start it in')}
          onClick={() => void addProject.add()}
        >
          <FolderPlus aria-hidden />
          {t('Add repository…')}
        </Button>
      )}
      {children}
      <Menu
        label={t('More actions')}
        icon={<MoreHorizontal size={16} aria-hidden="true" />}
        align="end"
        items={items}
        menuClassName="max-h-[60vh] overflow-auto"
      />
    </>
  )
}

/** The brief a thread starts with, as text the person can read and change before it goes into the new thread. */
export function IssueBrief({ row, online, starting }: { row: IssueRow; online: boolean; starting: IssueStarting }) {
  useLanguage()
  const { home, busy, error, draft, setDraft, editing, discard, start } = starting
  const brief = useQuery({
    queryKey: ipcQueryKeyOn(row.host, 'issues.brief', row.issue.id),
    queryFn: () => queryInvokerFor(row.host)('issues.brief', row.issue.id),
    enabled: editing,
    staleTime: 60_000,
    retry: false,
  })
  const failure = error ?? (editing && brief.isError ? errorText(brief.error) : null)
  const ready = !!home && online && !busy
  const submit = () => ready && start(home.id)
  if (!editing && !failure) return null
  return (
    <section className="flex flex-col gap-2" aria-label={t('Brief')}>
      {failure && (
        <p role="alert" className="m-0 text-caption text-bad">
          {failure}
        </p>
      )}
      {editing && (
        <>
          <Textarea
            autoFocus
            aria-label={t('Brief')}
            value={draft ?? (brief.data ? briefText(brief.data.prompt) : '')}
            // Read-only rather than disabled while it loads, so it can hold the keyboard from the start.
            readOnly={!brief.data && draft === null}
            className="max-h-80 min-h-40 font-mono text-caption"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                submit()
              }
            }}
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="m-0 flex-[1_1_240px] text-caption text-(--text-3)">
              {t('This is what the new thread starts with. Nothing is sent until you send it there.')}
            </p>
            <Button variant="secondary" onClick={discard}>
              {t('Cancel')}
            </Button>
            <Button variant="default" disabled={!ready} onClick={submit}>
              {t('Start thread')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
