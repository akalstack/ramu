import { hostAway } from '@ramu/shared/chat/waitingSend'
import { useComputers } from '../workspace/computers'
import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { IssueRow, IssueThreadLink } from '@ramu/shared/issues'
import {
  briefText,
  issueHome,
  issueRepository,
  planFirstPrompt,
  projectIssue,
  startedWork,
  type IssueHost,
} from '@ramu/shared/issueStart'
import type { Computer, Project, Task } from '@ramu/shared/types'
import { ChevronDown, FolderDown, FolderPlus, MoreHorizontal, ProjectGlyph, ThreadGlyph } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Textarea } from '@/components/desktop-input'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'
import { afterMenuCloses, Menu, type MenuEntry } from '../Menu'
import { copyText } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { projectIssues } from '../chat/issueProject'
import { openedChatOn, useIssueProjectHost } from '../chat/newChat'
import { newThreadFromIssue } from '../NewThread'
import { queryInvokerFor } from '../git/hostQuery'
import { ipcQueryKeyOn } from '../dataQueries'
import { useIssueProjectHosts } from '../navigation/SidebarChats'
import { useHostSelection } from '../workspace/HostSelection'
import { NEW_CHAT } from '../workspace/workspaceModel'
import { useAddProject } from '../workspace/addProject'
import type { HostThreads } from './hostThreads'

/** Where work on issues can start: the hosts with their repositories, and the one a new project opens on. */
export interface IssuePlaces {
  /** Null while no host can start a project from an issue: only threads start then, on the issue's own host. */
  project: string | null
  hosts: (IssueHost<Project> & { name: string; tasks: readonly Task[] })[]
}

export function useIssuePlaces(
  computers: readonly Pick<Computer, 'id' | 'name' | 'status'>[],
  sources: readonly HostThreads[],
): IssuePlaces {
  const project = useIssueProjectHost(useIssueProjectHosts(computers.map((computer) => computer.id)))
  return {
    project,
    hosts: computers.map(({ id, name, status }) => {
      const source = sources.find((entry) => entry.host === id)
      return {
        host: id,
        name,
        online: status === 'connected',
        projects: source?.projects ?? [],
        tasks: source?.tasks ?? [],
      }
    }),
  }
}

/**
 * Starting work from an issue. A project opens with the host's brief (or the person's edit of it) written and nothing
 * sent; a thread starts only in a repository known to be the issue's, or one the person names.
 */
function useStartFromIssue(row: IssueRow, places: IssuePlaces) {
  const { select } = useHostSelection()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const target = places.project ?? row.host
  const place = places.hosts.find((entry) => entry.host === target)
  const home = issueHome(row, target, places.hosts)
  const online = !!place?.online && !!places.hosts.find((entry) => entry.host === row.host)?.online
  const reached = useComputers()?.computers.filter(({ id }) => id === target || id === row.host)
  const offlineText = reached?.some(({ status }) => hostAway(status)) === false ? t('Connecting…') : t('Offline')
  /** Where a thread of its own starts; without projects, another host that has the repository does too. */
  const thread =
    home.kind === 'here'
      ? { host: target, project: home.project }
      : home.kind === 'elsewhere' && !places.project
        ? { host: home.host, project: home.project }
        : null
  const tasksOf = (host: string) => places.hosts.find((entry) => entry.host === host)?.tasks ?? []
  const existing = startedWork(
    row.issue.threads,
    (link) => !!tasksOf(link.host ?? row.host).find((task) => task.id === link.taskId)?.doneAt,
  )
  const begin = async (edited: string | null, go: (brief: string) => void) => {
    if (busy) return
    setError(null)
    setBusy(true)
    try {
      go(edited ?? (await queryInvokerFor(row.host)('issues.brief', row.issue.id)).prompt)
    } catch (e) {
      setError(errorText(e))
      return errorText(e)
    } finally {
      setBusy(false)
    }
  }
  const startProject = (edited: string | null = null) =>
    begin(edited, (brief) => {
      projectIssues.set(target, projectIssue(row, brief, projectIssues.get(target)))
      openedChatOn(target)
      select(target, { kind: 'new', projectId: NEW_CHAT })
    })
  const startThread = (
    host: string,
    projectId: string,
    { planFirst, edited = null }: { planFirst?: boolean; edited?: string | null } = {},
  ) =>
    begin(edited, (brief) => {
      const { id, url, key, tracker } = row.issue
      newThreadFromIssue({
        id,
        prompt: planFirst ? planFirstPrompt(brief) : brief,
        host,
        projectId,
        ...(host === row.host ? {} : { known: { url, key, tracker } }),
      })
      select(host, { kind: 'new', projectId })
    })
  const copyPrompt = async (edited: string | null) => {
    setError(null)
    try {
      const brief = edited ?? briefText((await queryInvokerFor(row.host)('issues.brief', row.issue.id)).prompt)
      await copyText(brief)
    } catch (e) {
      setError(errorText(e))
    }
  }
  return {
    projects: !!places.project,
    target,
    targetName: place?.name ?? '',
    home,
    thread,
    others: (place?.projects ?? []).filter((entry) => home.kind !== 'here' || entry.id !== home.project.id),
    existing,
    open: (link: IssueThreadLink) => select(link.host ?? row.host, { kind: 'task', taskId: link.taskId }),
    startProject,
    startThread,
    copyPrompt,
    online,
    offlineText,
    error,
    busy,
  }
}

const openLabel = (link: IssueThreadLink) => (link.project ? t('Open project') : t('Open thread'))

/** An issue row's own Start project, in the row's `action` place; the opened issue has the whole choice. */
export function IssueRowStart({ row, places }: { row: IssueRow; places: IssuePlaces }) {
  useLanguage()
  const { projects, thread, existing, open, online, offlineText, busy, startProject, startThread } = useStartFromIssue(
    row,
    places,
  )
  const label = existing ? openLabel(existing) : projects ? t('Start project') : t('Start thread')
  const ready = !!existing || (online && !busy && (projects || !!thread))
  const press = async () => {
    if (existing) return open(existing)
    const failure = projects ? await startProject() : thread && (await startThread(thread.host, thread.project.id))
    if (failure) notifyError(failure, 'Issues')
  }
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      title={
        existing
          ? `${label}: ${existing.title}`
          : !online
            ? offlineText
            : ready || busy
              ? label
              : t('Open the issue to choose a repository')
      }
      disabled={!ready}
      aria-busy={busy}
      onClick={() => void press()}
    >
      {(existing ? existing.project : projects) ? (
        <ProjectGlyph size={13} aria-hidden />
      ) : (
        <ThreadGlyph size={13} aria-hidden />
      )}
    </Button>
  )
}

/**
 * What the opened issue's header and its brief share: the draft of the brief, whether it is being edited, and the
 * actions, so the header's button and the brief's own start the same work.
 */
export function useIssueStart(row: IssueRow, places: IssuePlaces) {
  const { startProject, startThread, copyPrompt, ...rest } = useStartFromIssue(row, places)
  const [draft, setDraft] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  return {
    ...rest,
    draft,
    setDraft,
    editing,
    edit: () => setEditing(true),
    discard: () => {
      setDraft(null)
      setEditing(false)
    },
    startProject: () => void startProject(draft),
    startThread: (host: string, projectId: string, planFirst = false) =>
      void startThread(host, projectId, { planFirst, edited: draft }),
    copy: () => void copyPrompt(draft).catch((e) => notifyError(errorText(e), 'Issues')),
  }
}

type IssueStarting = ReturnType<typeof useIssueStart>

/**
 * The issue's one action, in its header as on a pull request: Start project opens a new project with the brief written
 * and the issue's repository in it. Once a project or thread is on the issue the button opens that instead, so a second
 * one is not started by accident. The menu beside it holds every other way to start.
 */
export function IssueStart({
  row,
  starting,
  children,
}: {
  row: IssueRow
  starting: IssueStarting
  /** What sits between the button and the menu: the link to the tracker. */
  children?: ReactNode
}) {
  useLanguage()
  const { projects, target, thread, others, existing, online, offlineText, busy } = starting
  const start = (entry: Project) => ({
    key: entry.id,
    label: entry.name,
    pick: true,
    onSelect: () => starting.startThread(target, entry.id),
  })
  const items: MenuEntry[] = [
    ...(online && projects && existing
      ? [{ key: 'another', label: t('Start another project'), onSelect: starting.startProject }]
      : []),
    ...(online && thread
      ? [
          ...(projects || existing
            ? [
                {
                  key: 'thread',
                  label: projects ? t('Start thread') : t('Start another thread'),
                  onSelect: () => starting.startThread(thread.host, thread.project.id),
                },
              ]
            : []),
          {
            key: 'plan',
            label: t('Start with plan first'),
            onSelect: () => starting.startThread(thread.host, thread.project.id, true),
          },
        ]
      : []),
    ...(online && (projects || thread)
      ? [{ key: 'edit', label: t('Edit brief…'), onSelect: () => afterMenuCloses(starting.edit) }]
      : []),
    { key: 'copy', label: t('Copy prompt'), onSelect: starting.copy },
    ...(online && others.length
      ? [
          { key: 'sep-projects', separator: true as const },
          { key: 'heading-projects', heading: t('Start in another repository') },
          ...others.map(start),
        ]
      : []),
  ]
  return (
    <>
      {existing ? (
        <Button variant="secondary" title={existing.title} onClick={() => starting.open(existing)}>
          {existing.project ? <ProjectGlyph aria-hidden /> : <ThreadGlyph aria-hidden />}
          {openLabel(existing)}
        </Button>
      ) : projects ? (
        <Button
          variant="secondary"
          disabled={!online || busy}
          title={online ? t('Opens a new project with this issue in it. Nothing is sent yet.') : offlineText}
          onClick={starting.startProject}
        >
          <ProjectGlyph aria-hidden />
          {t('Start project')}
        </Button>
      ) : thread || !online ? (
        <Button
          variant="secondary"
          disabled={!online || busy}
          title={online && thread ? t('Starts it in {0}', { '0': thread.project.name }) : offlineText}
          onClick={() => thread && starting.startThread(thread.host, thread.project.id)}
        >
          <ThreadGlyph aria-hidden />
          {t('Start thread')}
        </Button>
      ) : (
        <FindRepository row={row} starting={starting} choices={others.map(start)} />
      )}
      {children}
      <Menu
        label={t('More actions')}
        icon={<MoreHorizontal size={16} aria-hidden="true" />}
        align="end"
        items={items}
      />
    </>
  )
}

/** On a host that starts only threads, when it does not have the issue's repository: get it, or name one to use. */
function FindRepository({ row, starting, choices }: { row: IssueRow; starting: IssueStarting; choices: MenuEntry[] }) {
  const adding = useAddProject(starting.target)
  const repository = issueRepository(row.issue)
  if (repository)
    return (
      <Button
        variant="secondary"
        disabled={adding.busy}
        title={t('Clone {0} to this host', { '0': repository.name })}
        onClick={() => void adding.cloneProject(repository.name, repository.cloneUrl)}
      >
        <FolderDown aria-hidden />
        {t('Clone repository')}
      </Button>
    )
  if (choices.length)
    return (
      <Menu
        label={t('Start in a repository')}
        icon={
          <>
            <span>{t('Start in a repository')}</span>
            <ChevronDown size={12} aria-hidden="true" />
          </>
        }
        disabled={starting.busy}
        className="ghost h-7 gap-1 px-2 text-[length:var(--font-control)]"
        items={choices}
      />
    )
  return (
    <Button
      variant="secondary"
      disabled={adding.busy}
      title={t('This host has no repository to start it in')}
      onClick={() => void adding.add()}
    >
      <FolderPlus aria-hidden />
      {t('Add repository…')}
    </Button>
  )
}

/** The brief work starts with, as text the person can read and change before it goes into the message box. */
export function IssueBrief({ row, starting }: { row: IssueRow; starting: IssueStarting }) {
  useLanguage()
  const { projects, thread, online, busy, error, draft, setDraft, editing, discard } = starting
  const brief = useQuery({
    queryKey: ipcQueryKeyOn(row.host, 'issues.brief', row.issue.id),
    queryFn: () => queryInvokerFor(row.host)('issues.brief', row.issue.id),
    enabled: editing,
    staleTime: 60_000,
    retry: false,
  })
  const failure = error ?? (editing && brief.isError ? errorText(brief.error) : null)
  const startThread = () => thread && starting.startThread(thread.host, thread.project.id)
  const ready = online && !busy && (projects || !!thread)
  const submit = () => {
    if (!ready) return
    if (projects) starting.startProject()
    else startThread()
  }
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
              {t('This goes into the message box. Nothing is sent until you send it there.')}
            </p>
            <Button variant="secondary" onClick={discard}>
              {t('Cancel')}
            </Button>
            {projects && thread && (
              <Button variant="secondary" disabled={!ready} onClick={startThread}>
                {t('Start thread')}
              </Button>
            )}
            <Button variant="default" disabled={!ready} onClick={submit}>
              {projects ? t('Start project') : t('Start thread')}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
