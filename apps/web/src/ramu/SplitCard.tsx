import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ACCESS_LABELS } from '@ramu/shared/accessLabels'
import { pullRequestRowDetail } from '@ramu/shared/pullRequests'
import { roomActionLabel, type RoomAction } from '@ramu/shared/chat/threadStatus'
import { splitPartChip, type WorkSplit, type WorkSplitAction, type WorkSplitPart } from '@ramu/shared/workCards'
import { Button } from '@/components/desktop-button'
import { Input, Textarea } from '@/components/desktop-input'
import { Pill } from '@/components/tone'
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
import { CardHeader, TranscriptCard } from '../chat/TranscriptCard'

const SPLIT_STATE: Record<WorkSplit['state'], string> = {
  proposed: 'Not started',
  running: 'Working',
  done: 'Done',
  stopped: 'Stopped',
}

/**
 * A part's state as a chip, following its thread live on this host with its sidebar row's words: Waiting for room with
 * its place in line and Start now, Starting, Running, Done, Failed, and Held only while the person decides on a match.
 */
function PartState({ part }: { part: WorkSplitPart }) {
  const chip = usePartChip(part)
  const title = chip.title ? t(chip.title.text, chip.title.values) : undefined
  return (
    <Pill
      tone={chip.tone}
      className="max-w-[60%] min-w-0"
      title={title}
      aria-label={title ?? t(chip.label, chip.values)}
    >
      <span className="min-w-0 truncate">{t(chip.label, chip.values)}</span>
    </Pill>
  )
}

/** A part's chip, from its thread as this device's store has it right now. */
function usePartChip(part: WorkSplitPart) {
  const host = useHost()
  const live = useWorkspaceTask(host.id, part.taskId && !part.host ? part.taskId : '')
  return splitPartChip(part, live)
}

/** Start now for a part whose thread waits for room, beside its Stop and Open as on its own work card. */
function StartNow({ taskId, how, size }: { taskId: string; how: RoomAction; size: 'xs' | 'sm' }) {
  const host = useHost()
  return (
    <Button
      variant="ghost"
      size={size}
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
  if (!query.data)
    return (
      <section className="my-2 rounded-(--radius-m) bg-fill p-[12px_15px] text-caption text-muted-foreground">
        {query.error ? errorText(query.error) : t('Loading…')}
      </section>
    )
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
 * One card for a request across projects: a row per part with its project, what it needs and its state, Start all and
 * Edit before anything runs, Reply or Start anyway where a running thread already does a part, conflicts between
 * parallel branches, and at the end the pull requests in their merge order. A card with one part shows that thread
 * once, with its Start or Stop beside its other actions; its Reply and Start anyway settle it on their own.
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
  // A withdrawn card folds to its title and reason; what it proposed opens on request.
  const [unfolded, setUnfolded] = useState(false)
  const folded = !!split.withdrawn && !unfolded
  const jobOf = (id: string) => split.parts.find((part) => part.id === id)?.job ?? id
  const single = split.parts.length === 1 ? split.parts[0] : null
  const unresolved = split.parts.some((part) => part.match && part.state === 'proposed')
  const working = split.parts.some((part) => part.state === 'running')
  const pulls = split.mergeOrder
    ?.map((id) => split.parts.find((part) => part.id === id))
    .filter((part): part is WorkSplitPart => !!part?.pullRequest)
  const details = (part: WorkSplitPart) => (
    <PartDetails
      part={part}
      single={!!single}
      splitState={split.state}
      busy={busy}
      readOnly={readOnly}
      editing={editing === part.id}
      jobOf={jobOf}
      onEdit={(open) => setEditing(open ? part.id : null)}
      onAct={onAct}
    />
  )
  return (
    <TranscriptCard label={split.request} data-split-card="">
      <CardHeader
        icon={<Workflow />}
        title={
          // The only part's job reads in full; a multi-part request names the card in one line.
          <span className={single ? 'line-clamp-2 break-words' : 'block truncate'}>
            {single ? single.job : split.request}
          </span>
        }
        trailing={
          split.withdrawn ? (
            <span className="flex-none text-caption text-muted-foreground">{t('Withdrawn')}</span>
          ) : single ? (
            <PartState part={single} />
          ) : (
            <span className="flex-none text-caption text-muted-foreground">{t(SPLIT_STATE[split.state])}</span>
          )
        }
      />
      <div className="flex min-w-0 flex-col gap-1.5 px-3 pb-2.5 pl-9">
        {split.withdrawn && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
            <span className="min-w-0 break-words">{t('Withdrawn: {0}', { 0: split.withdrawn })}</span>
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2 font-normal"
              aria-expanded={unfolded}
              onClick={() => setUnfolded(!unfolded)}
            >
              {unfolded ? t('Hide parts') : t('Show parts')}
              <ChevronRight data-icon="inline-end" className={unfolded ? 'rotate-90' : undefined} />
            </Button>
          </div>
        )}
        {folded ? null : single ? (
          details(single)
        ) : (
          <ol className="m-0 mt-0.5 flex list-none flex-col gap-2 p-0">
            {split.parts.map((part) => (
              <li key={part.id} className="flex min-w-0 flex-col gap-1 rounded-(--radius-s) border border-(--line) p-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">{part.job}</span>
                  <PartState part={part} />
                </div>
                {details(part)}
              </li>
            ))}
          </ol>
        )}

        {!folded &&
          split.conflicts.map((conflict) => (
            <div
              key={conflict.parts.join(':')}
              className="flex min-w-0 items-start gap-2 text-caption text-bad"
              role="status"
            >
              <CircleAlert size={13} className="mt-0.5 flex-none" aria-hidden="true" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="min-w-0">
                  {t('{0} and {1} conflict in {2}: {3}', {
                    0: jobOf(conflict.parts[0]),
                    1: jobOf(conflict.parts[1]),
                    2: conflict.project,
                    3: conflict.files.join(', '),
                  })}
                </span>
                {conflict.choice ? (
                  <span className="text-muted-foreground">
                    {conflict.choice === 'rebase'
                      ? t('{0} rebases on {1}', { 0: jobOf(conflict.parts[1]), 1: jobOf(conflict.parts[0]) })
                      : t('Kept as separate pull requests')}
                  </span>
                ) : (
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
                )}
              </div>
            </div>
          ))}
        {!folded &&
          split.clean.map((project) => (
            <div key={project} className="flex items-center gap-2 text-caption text-ok">
              <CircleCheck size={13} aria-hidden="true" />
              {t('Parallel parts in {0} merge without conflicts', { 0: project })}
            </div>
          ))}

        {/* One pull request needs no order; the part's own row links it. */}
        {pulls && pulls.length > 1 && (
          <div>
            <div className="text-caption text-muted-foreground">{t('Merge in this order')}</div>
            <ol className="m-0 list-decimal pl-5 text-caption">
              {pulls.map((part) => (
                <li key={part.id}>
                  <PullRequestLink part={part} named />
                </li>
              ))}
            </ol>
          </div>
        )}

        {!single && !readOnly && (split.state === 'proposed' || working) && (
          <div className="mt-0.5 flex flex-wrap items-center justify-end gap-2">
            {split.state === 'proposed' && unresolved && (
              <span className="mr-auto min-w-0 text-caption text-muted-foreground">
                {t('Choose Start anyway or Wait for it first.')}
              </span>
            )}
            {split.state === 'proposed' ? (
              <Button size="sm" disabled={busy || unresolved} onClick={() => void onAct({ kind: 'start' })}>
                <Play data-icon="inline-start" />
                {t('Start all')}
              </Button>
            ) : (
              <Button variant="ghost" size="sm" disabled={busy} onClick={() => void onAct({ kind: 'stop' })}>
                <Square data-icon="inline-start" />
                {t('Stop all')}
              </Button>
            )}
          </div>
        )}
      </div>
    </TranscriptCard>
  )
}

/**
 * Everything under a part's title: its project and needs, an error, the running thread it matched, and one row of
 * actions. Edit and the pull request lead the row; the next step (Reply, Start, Open) ends it, so a long warning or
 * project name wraps above the row instead of pushing a button out of a narrow chat.
 */
function PartDetails({
  part,
  single,
  splitState,
  busy,
  readOnly,
  editing,
  jobOf,
  onEdit,
  onAct,
}: {
  part: WorkSplitPart
  single: boolean
  splitState: WorkSplit['state']
  busy: boolean
  readOnly: boolean
  editing: boolean
  jobOf: (id: string) => string
  onEdit: (open: boolean) => void
  onAct: (action: WorkSplitAction) => Promise<boolean>
}) {
  const size = single ? 'sm' : 'xs'
  const proposed = part.state === 'proposed'
  const matched = !!part.match && proposed
  const canEdit = !readOnly && proposed
  const canStop = !readOnly && part.state === 'running'
  // A part on another linked host opens from that host.
  const canOpen = !readOnly && !!part.taskId && !part.host
  const canStart = !readOnly && single && proposed && !matched && splitState === 'proposed'
  const canSettle = !readOnly && matched
  const startNow = usePartChip(part).startNow
  const labelAccount = useAccountLabel('mention')
  const login = part.namedLogin && labelAccount(part.namedLogin.provider, part.namedLogin.accountId)
  const canStartNow = !readOnly && !!startNow && !!part.taskId
  const hasActions = !!part.pullRequest || canEdit || canStop || canOpen || canStart || canSettle || canStartNow
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
        <span className="min-w-0 truncate">
          {part.host ? t('{0} on {1}', { 0: part.project.name, 1: part.host }) : part.project.name}
        </span>
        {part.needs.length > 0 && <span>{t('After {0}', { 0: part.needs.map(jobOf).join(', ') })}</span>}
        {part.branch && <span className="min-w-0 truncate font-mono">{part.branch}</span>}
        {part.model && (
          <span className="min-w-0 truncate">{[part.model, part.effort].filter(Boolean).join(' · ')}</span>
        )}
        {login && <span className="min-w-0 truncate">{t('Login: {0}', { 0: login })}</span>}
        {part.access && <span>{t(ACCESS_LABELS[part.access])}</span>}
      </div>
      {part.goal && (
        <div className="line-clamp-3 min-w-0 text-caption break-words text-muted-foreground" title={part.goal}>
          {t('Goal: {0}', { 0: part.goal })}
        </div>
      )}
      {part.error && <div className="text-caption break-words text-bad">{part.error}</div>}
      {matched && (
        <div className="flex min-w-0 items-start gap-1.5 text-caption text-muted-foreground">
          <CircleAlert size={13} className="mt-0.5 flex-none text-need" aria-hidden="true" />
          <span className="min-w-0 flex-1 break-words">
            {part.match!.files.length ? (
              <>
                {t('Changes the same files as "{0}":', { 0: part.match!.job })}{' '}
                <span className="font-mono">{part.match!.files.join(', ')}</span>
              </>
            ) : (
              t('A running thread may already do this: {0}', { 0: part.match!.job })
            )}
          </span>
        </div>
      )}
      {hasActions && (
        <div className="-ml-1.5 flex min-w-0 flex-wrap items-center gap-1">
          {part.pullRequest && <PullRequestLink part={part} />}
          {canEdit && (
            <Button variant="ghost" size={size} aria-expanded={editing} onClick={() => onEdit(!editing)}>
              <SquarePen data-icon="inline-start" />
              {t('Edit')}
            </Button>
          )}
          {canStop && (
            <Button
              variant="ghost"
              size={size}
              disabled={busy}
              // The only part's Stop stops the whole card.
              onClick={() => void onAct(single ? { kind: 'stop' } : { kind: 'stop', partId: part.id })}
            >
              <Square data-icon="inline-start" />
              {t('Stop')}
            </Button>
          )}
          {canStartNow && <StartNow taskId={part.taskId!} how={startNow!} size={size} />}
          {canOpen && <OpenThread taskId={part.taskId!} size={size} />}
          {(canSettle || canStart) && (
            <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
              {canSettle ? (
                <>
                  <OpenThread taskId={part.match!.taskId} size={size} />
                  <Button
                    variant="ghost"
                    size={size}
                    disabled={busy}
                    onClick={() => void onAct({ kind: 'start-anyway', partId: part.id })}
                  >
                    {t('Start anyway')}
                  </Button>
                  <Button
                    variant="default"
                    size={size}
                    disabled={busy}
                    onClick={() => void onAct({ kind: 'wait-for', partId: part.id })}
                  >
                    <Hourglass data-icon="inline-start" />
                    {t('Wait for it')}
                  </Button>
                </>
              ) : (
                <Button variant="default" size={size} disabled={busy} onClick={() => void onAct({ kind: 'start' })}>
                  <Play data-icon="inline-start" />
                  {t('Start')}
                </Button>
              )}
            </div>
          )}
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

function OpenThread({ taskId, size }: { taskId: string; size: 'xs' | 'sm' }) {
  const ws = useWorkspace()
  return (
    <Button variant="ghost" size={size} className="ml-auto" onClick={() => ws.openTask(taskId)}>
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
