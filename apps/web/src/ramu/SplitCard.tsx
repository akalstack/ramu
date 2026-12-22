import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { roomActionLabel, type RoomAction } from '@ramu/shared/chat/threadStatus'
import { splitPartChip, type WorkSplit, type WorkSplitAction, type WorkSplitPart } from '@ramu/shared/workCards'
import { Button } from '@/components/desktop-button'
import { Input, Textarea } from '@/components/desktop-input'
import {
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ExternalLink,
  GitPullRequest,
  Hourglass,
  Play,
  Square,
  SquarePen,
  Trash2,
  Workflow,
} from '@/icons'
import { notifyError } from '../chat/Notifications'
import { useHostWriteAccess } from '../composer/useHostWriteAccess'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { t, useLanguage } from '../i18n'
import { useAccountLabel } from '../settings/accountNames'
import { invoke as openOnThisComputer } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace, useWorkspaceTask } from '../workspace/workspace'
import { TranscriptRow, TranscriptRowGroup } from '../chat/TranscriptRow'

const SPLIT_STATE: Record<WorkSplit['state'], string> = {
  proposed: 'Not started',
  running: 'Working',
  done: 'Done',
  stopped: 'Stopped',
}

const CHIP_TONE = { neutral: 'muted', accent: 'accent', ok: 'good', warn: 'warn', bad: 'bad' } as const

/** A part's chip, from its thread as this device's store has it right now. */
function usePartChip(part: WorkSplitPart) {
  const host = useHost()
  const live = useWorkspaceTask(host.id, part.taskId && !part.host ? part.taskId : '')
  return splitPartChip(part, live)
}

/** Start now for a part whose thread waits for room, beside its Stop and Open as on its own work card. */
function StartNow({ taskId, how }: { taskId: string; how: RoomAction }) {
  const host = useHost()
  return (
    <Button
      variant="ghost"
      size="xs"
      title={t('Starts it now, even though this host is busy.')}
      onClick={() =>
        void host
          .invoke('threads.startNow', taskId)
          .catch((error: unknown) => notifyError(errorText(error), t('Start now')))
      }
    >
      <Play data-icon="inline-start" />
      {t(roomActionLabel(how))}
    </Button>
  )
}

/** A request a thread split across projects, read from the host that holds it and acted on there. */
export function WorkSplitEvent({ splitId }: { splitId: string }) {
  const host = useHost()
  const query = useQuery({
    queryKey: ipcQueryKeyOn(host.id, 'threads.split', splitId),
    queryFn: () => queryInvokerFor(host.id)('threads.split', splitId),
    enabled: host.status !== 'offline',
    // The host starts parts and reads branches on its own; a card with work under way is read again every few seconds.
    refetchInterval: (current) => (current.state.data?.state === 'running' ? 4_000 : 30_000),
  })
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  if (!query.data) {
    const words = query.error ? errorText(query.error) : t('Loading…')
    return <TranscriptRow label={words} role="status" icon={<Workflow />} title={words} />
  }
  const act = async (action: WorkSplitAction) => {
    if (!canWrite()) return false
    setBusy(true)
    try {
      await host.invoke('threads.splitAction', splitId, action)
      await query.refetch()
      return true
    } catch (error) {
      notifyError(errorText(error), t('Requests across projects'))
      return false
    } finally {
      setBusy(false)
    }
  }
  return <SplitCardView split={query.data} busy={busy} readOnly={viewOnly} onAct={act} />
}

/**
 * A request across projects: one row per part with its state, project and next step, under one line with Start all or
 * Stop all; conflicts between parallel branches; and at the end the pull requests in their merge order. A request with
 * one part is that part's row alone. A withdrawn one folds to its title and reason.
 */
export function SplitCardView({
  split,
  busy,
  readOnly,
  onAct,
}: {
  split: WorkSplit
  busy: boolean
  readOnly: boolean
  onAct: (action: WorkSplitAction) => Promise<boolean>
}) {
  useLanguage()
  const [editing, setEditing] = useState<string | null>(null)
  const jobOf = (id: string) => split.parts.find((part) => part.id === id)?.job ?? id
  const single = split.parts.length === 1
  const unresolved = split.parts.some((part) => part.match && part.state === 'proposed')
  const working = split.parts.some((part) => part.state === 'running')
  const pulls = split.mergeOrder
    ?.map((id) => split.parts.find((part) => part.id === id))
    .filter((part): part is WorkSplitPart => !!part?.pullRequest)
  const parts = split.parts.map((part) => (
    <PartRow
      key={part.id}
      part={part}
      splitId={split.id}
      single={single}
      splitState={split.state}
      withdrawn={!!split.withdrawn}
      busy={busy}
      readOnly={readOnly}
      editing={editing === part.id}
      jobOf={jobOf}
      onEdit={(open) => setEditing(open ? part.id : null)}
      onAct={onAct}
    />
  ))
  if (split.withdrawn)
    return (
      <TranscriptRow
        label={split.request}
        icon={<Workflow />}
        state={{ text: t('Withdrawn'), tone: 'muted' }}
        title={single ? split.parts[0]!.job : split.request}
        line={{ text: split.withdrawn, tone: 'muted' }}
        memoryKey={`split:${split.id}`}
        data-split-card=""
      >
        <div className="w-full">{parts}</div>
      </TranscriptRow>
    )

  const rest = (
    <>
      {split.conflicts.map((conflict) => (
        <ConflictRow
          key={conflict.parts.join(':')}
          conflict={conflict}
          jobOf={jobOf}
          busy={busy}
          readOnly={readOnly}
          onAct={onAct}
        />
      ))}
      {split.clean.map((project) => (
        <TranscriptRow
          key={project}
          label={project}
          role="note"
          icon={<CircleCheck className="text-ok" />}
          title={t('Parallel parts in {0} merge without conflicts', { 0: project })}
        />
      ))}
      {/* One pull request needs no order; the part's own row links it. */}
      {pulls && pulls.length > 1 && (
        <TranscriptRow
          label={t('Merge in this order')}
          icon={<GitPullRequest />}
          title={t('Merge in this order')}
          ongoing
          memoryKey={`split:${split.id}:order`}
          startsOpen
        >
          <ol className="m-0 list-decimal pl-5 text-caption">
            {pulls.map((part) => (
              <li key={part.id}>
                <PullRequestLink part={part} named />
              </li>
            ))}
          </ol>
        </TranscriptRow>
      )}
    </>
  )
  if (single)
    return (
      <div data-split-card="">
        {parts}
        {rest}
      </div>
    )
  return (
    <TranscriptRowGroup
      label={split.request}
      icon={<Workflow />}
      note={
        split.state === 'proposed' && unresolved && !readOnly
          ? t('Choose Start anyway or Wait for it first.')
          : t(SPLIT_STATE[split.state])
      }
      asks={!readOnly && split.state === 'proposed'}
      actions={
        !readOnly &&
        (split.state === 'proposed' ? (
          <Button size="xs" disabled={busy || unresolved} onClick={() => void onAct({ kind: 'start' })}>
            <Play data-icon="inline-start" />
            {t('Start all')}
          </Button>
        ) : (
          working && (
            <Button variant="ghost" size="xs" disabled={busy} onClick={() => void onAct({ kind: 'stop' })}>
              <Square data-icon="inline-start" />
              {t('Stop all')}
            </Button>
          )
        ))
      }
      data-split-card=""
    >
      {parts}
      {rest}
    </TranscriptRowGroup>
  )
}

/** Two parallel branches that change the same lines: it reads in full until the person chooses what happens. */
function ConflictRow({
  conflict,
  jobOf,
  busy,
  readOnly,
  onAct,
}: {
  conflict: WorkSplit['conflicts'][number]
  jobOf: (id: string) => string
  busy: boolean
  readOnly: boolean
  onAct: (action: WorkSplitAction) => Promise<boolean>
}) {
  const words = t('{0} and {1} conflict in {2}: {3}', {
    0: jobOf(conflict.parts[0]),
    1: jobOf(conflict.parts[1]),
    2: conflict.project,
    3: conflict.files.join(', '),
  })
  return (
    <TranscriptRow
      label={words}
      role="status"
      icon={<CircleAlert className="text-bad" />}
      title={words}
      titleText={words}
      ongoing={!conflict.choice}
      asks={!conflict.choice && !readOnly}
      line={
        conflict.choice
          ? {
              text:
                conflict.choice === 'rebase'
                  ? t('{0} rebases on {1}', { 0: jobOf(conflict.parts[1]), 1: jobOf(conflict.parts[0]) })
                  : t('Kept as separate pull requests'),
              tone: 'muted',
            }
          : undefined
      }
      below={
        !conflict.choice &&
        !readOnly && (
          <div className="-ml-2 flex flex-wrap items-center gap-1">
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => void onAct({ kind: 'rebase', parts: conflict.parts })}
            >
              {t('Rebase on the other')}
            </Button>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              onClick={() => void onAct({ kind: 'keep-both', parts: conflict.parts })}
            >
              {t('Keep both as separate pull requests')}
            </Button>
          </div>
        )
      }
    >
      <p className="m-0 text-caption text-muted-foreground [overflow-wrap:anywhere]">{words}</p>
    </TranscriptRow>
  )
}

/**
 * One part, following its thread live on this host with its sidebar row's words. What it would run as stays open until
 * it starts; a running thread that may already do it, and the choice that asks for, always show.
 */
function PartRow({
  part,
  splitId,
  single,
  splitState,
  withdrawn,
  busy,
  readOnly,
  editing,
  jobOf,
  onEdit,
  onAct,
}: {
  part: WorkSplitPart
  splitId: string
  single: boolean
  splitState: WorkSplit['state']
  withdrawn: boolean
  busy: boolean
  readOnly: boolean
  editing: boolean
  jobOf: (id: string) => string
  onEdit: (open: boolean) => void
  onAct: (action: WorkSplitAction) => Promise<boolean>
}) {
  const proposed = part.state === 'proposed'
  const matched = !!part.match && proposed
  const canEdit = !readOnly && proposed && !withdrawn
  const canStop = !readOnly && part.state === 'running'
  // A part on another linked host opens from that host.
  const canOpen = !readOnly && !!part.taskId && !part.host
  const canStart = !readOnly && single && proposed && !matched && splitState === 'proposed'
  const chip = usePartChip(part)
  const labelAccount = useAccountLabel('mention')
  const login = part.namedLogin && labelAccount(part.namedLogin.provider, part.namedLogin.accountId)
  const project = part.host ? t('{0} on {1}', { 0: part.project.name, 1: part.host }) : part.project.name
  const match = !matched
    ? ''
    : part.match!.files.length
      ? `${t('Changes the same files as "{0}":', { 0: part.match!.job })} ${part.match!.files.join(', ')}`
      : t('A running thread may already do this: {0}', { 0: part.match!.job })
  return (
    <TranscriptRow
      label={part.job}
      icon={<Workflow />}
      state={{ text: t(chip.label, chip.values), tone: CHIP_TONE[chip.tone] }}
      title={part.job}
      titleText={chip.title ? `${part.job} · ${t(chip.title.text, chip.title.values)}` : part.job}
      // The open details name it until the part starts.
      note={proposed && !withdrawn ? undefined : project}
      asks={canEdit && single}
      ongoing={!withdrawn && (proposed || ['running', 'waiting'].includes(part.state))}
      line={part.error ? { text: part.error, tone: 'bad', preview: true } : undefined}
      memoryKey={`split:${splitId}:${part.id}`}
      startsOpen={proposed && !withdrawn}
      aside={part.pullRequest && <PullRequestLink part={part} />}
      actions={
        <>
          {canEdit && (
            <Button variant="ghost" size="xs" aria-expanded={editing} onClick={() => onEdit(!editing)}>
              <SquarePen data-icon="inline-start" />
              {t('Edit')}
            </Button>
          )}
          {canStop && (
            <Button
              variant="ghost"
              size="xs"
              disabled={busy}
              // The only part's Stop stops the whole request.
              onClick={() => void onAct(single ? { kind: 'stop' } : { kind: 'stop', partId: part.id })}
            >
              <Square data-icon="inline-start" />
              {t('Stop')}
            </Button>
          )}
          {!readOnly && chip.startNow && part.taskId && <StartNow taskId={part.taskId} how={chip.startNow} />}
          {canOpen && <OpenThread taskId={part.taskId!} />}
          {canStart && (
            <Button variant="default" size="xs" disabled={busy} onClick={() => void onAct({ kind: 'start' })}>
              <Play data-icon="inline-start" />
              {t('Start')}
            </Button>
          )}
        </>
      }
      below={
        (matched || editing) && (
          <>
            {matched && <p className="m-0 pb-1 text-caption text-need [overflow-wrap:anywhere]">{match}</p>}
            {matched && !readOnly && (
              <div className="-ml-2 flex flex-wrap items-center gap-1">
                <OpenThread taskId={part.match!.taskId} />
                <Button
                  variant="ghost"
                  size="xs"
                  disabled={busy}
                  onClick={() => void onAct({ kind: 'start-anyway', partId: part.id })}
                >
                  {t('Start anyway')}
                </Button>
                <Button
                  variant="default"
                  size="xs"
                  disabled={busy}
                  onClick={() => void onAct({ kind: 'wait-for', partId: part.id })}
                >
                  <Hourglass data-icon="inline-start" />
                  {t('Wait for it')}
                </Button>
              </div>
            )}
            {editing && (
              <EditPart
                part={part}
                busy={busy}
                onCancel={() => onEdit(false)}
                onSave={(action) =>
                  void onAct(action).then((done) => {
                    if (done) onEdit(false)
                  })
                }
              />
            )}
          </>
        )
      }
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
        <span className="min-w-0 truncate">{project}</span>
        {part.needs.length > 0 && <span>{t('After {0}', { 0: part.needs.map(jobOf).join(', ') })}</span>}
        {part.branch && <span className="min-w-0 truncate font-mono">{part.branch}</span>}
        {part.model && (
          <span className="min-w-0 truncate">{[part.model, part.effort].filter(Boolean).join(' · ')}</span>
        )}
        {login && <span className="min-w-0 truncate">{t('Login: {0}', { 0: login })}</span>}
        {part.access && <span>{t(ACCESS_LABELS[part.access])}</span>}
      </div>
      {part.goal && (
        <p className="m-0 text-caption break-words text-muted-foreground">{t('Goal: {0}', { 0: part.goal })}</p>
      )}
      {part.error && <p className="m-0 text-caption break-words text-bad">{part.error}</p>}
    </TranscriptRow>
  )
}

function PullRequestLink({ part, named = false }: { part: WorkSplitPart; named?: boolean }) {
  const pull = part.pullRequest!
  return (
    <Button
      variant="ghost"
      size="xs"
      className={named ? '-ml-2' : undefined}
      onClick={() => void openOnThisComputer('app.openExternal', pull.url)}
    >
      <GitPullRequest data-icon="inline-start" />
      {named
        ? `${part.project.name} #${pull.number} · ${pullRequestRowDetail(pull, t)}`
        : pullRequestRowDetail(pull, t)}
      <ExternalLink data-icon="inline-end" />
    </Button>
  )
}

function OpenThread({ taskId }: { taskId: string }) {
  const ws = useWorkspace()
  return (
    <Button variant="ghost" size="xs" onClick={() => ws.openTask(taskId)}>
      {t('Open')}
      <ChevronRight data-icon="inline-end" />
    </Button>
  )
}

/** Edit for one part before it starts: its project, its job and brief, or Remove. */
function EditPart({
  part,
  busy,
  onCancel,
  onSave,
}: {
  part: WorkSplitPart
  busy: boolean
  onCancel: () => void
  onSave: (action: WorkSplitAction) => void
}) {
  useLanguage()
  const ws = useWorkspace()
  const [projectId, setProjectId] = useState(part.project.id)
  const [job, setJob] = useState(part.job)
  const [prompt, setPrompt] = useState(part.prompt)
  const project = ws.projects.find((entry) => entry.id === projectId)
  const changed = projectId !== part.project.id || job.trim() !== part.job || prompt.trim() !== part.prompt
  return (
    <div className="flex flex-col gap-2 pt-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="w-16 flex-none text-caption text-muted-foreground">{t('Project')}</span>
        <Menu
          standard
          label={t('Project')}
          items={ws.projects.map((entry) => ({
            key: entry.id,
            selected: entry.id === projectId,
            label: entry.name,
            onSelect: () => setProjectId(entry.id),
          }))}
          className="flex min-h-7 items-center gap-1.5 rounded-(--radius-s) px-2 text-control hover:bg-hover"
          icon={<>{project?.name ?? part.project.name}</>}
        />
      </div>
      <Input value={job} aria-label={t('Job')} onChange={(event) => setJob(event.target.value)} disabled={busy} />
      <Textarea
        value={prompt}
        rows={3}
        aria-label={t('First message')}
        onChange={(event) => setPrompt(event.target.value)}
        disabled={busy}
      />
      <div className="flex items-center justify-end gap-1">
        <Button
          variant="ghost"
          size="sm"
          className="mr-auto"
          disabled={busy}
          onClick={() => onSave({ kind: 'remove', partId: part.id })}
        >
          <Trash2 data-icon="inline-start" />
          {t('Remove')}
        </Button>
        <Button variant="ghost" size="sm" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          disabled={busy || !changed || !job.trim() || !prompt.trim()}
          onClick={() =>
            onSave({
              kind: 'edit',
              partId: part.id,
              ...(projectId !== part.project.id ? { projectId } : {}),
              ...(job.trim() !== part.job ? { job: job.trim() } : {}),
              ...(prompt.trim() !== part.prompt ? { prompt: prompt.trim() } : {}),
            })
          }
        >
          {t('Save')}
        </Button>
      </div>
    </div>
  )
}
