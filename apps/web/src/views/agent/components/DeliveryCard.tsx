import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { deliveryAttempts, type DeliveryAttemptView } from '@ramu/shared/chat/deliveryAttempts'
import {
  DELIVERY_TITLES,
  DELIVERY_PHASES,
  DEPLOY_TITLES,
  checksStage,
  deliveryFailure,
  deliveryOutcome,
  deliveryPhases,
  deployPhase,
  landedSummary,
  stepDuration,
  type DeliveryFailure,
  type DeliveryLine,
  type DeliveryPhase,
} from '@ramu/shared/chat/deliveryTimeline'
import { holdWaitText } from '@ramu/shared/chat/threadStatus'
import { ordinal } from '@ramu/shared/i18n'
import type { DeliveryAction, DeliveryEntry, DeliverySkip, DeployControl } from '@ramu/shared/ship'
import type { AgentEvent, Task } from '@ramu/shared/types'
import { cn } from 'cn'
import {
  Check,
  ChevronDown,
  ChevronRight,
  CirclePause,
  CircleX,
  Clock,
  ExternalLink,
  FileDiff,
  GitMerge,
  ListOrdered,
  LoaderCircle,
  RotateCcw,
  SkipForward,
  Square,
  TriangleAlert,
  Undo2,
  Wrench,
} from '@/icons'
import { Button } from '@/components/desktop-button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { notifyError } from '../../../chat/Notifications'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { DeliveryQueueDialog } from '../../../live/DeliveryQueueDialog'
import { LandingPreviewDialog } from '../../../live/LandingPreviewDialog'
import { PreLandReviewSwitch } from '../../../live/PreLandReviewSwitch'
import { useHost } from '../../../workspace/HostProvider'
import { useHostTask, useWorkspace } from '../../../workspace/workspace'
import { openThread } from '../../../navigation/openThread'
import { deliveryAction } from '../../../workspace/deliverThread'
import { ChecksSetup } from './ChecksSetup'

/** The thread's newest delivery card: only it offers controls, so an older card reads as history. */
export const LatestDelivery = createContext<string | null>(null)

/**
 * A thread's delivery through its repository's line, as one card where it started: each finished step a line with how
 * long it took, the step under way last and live, and the person's controls for where it stands now.
 */
export function DeliveryCard({
  event,
  taskId,
  interactive = true,
}: {
  event: Extract<AgentEvent, { kind: 'delivery' }>
  taskId?: string
  interactive?: boolean
}) {
  const latest = useContext(LatestDelivery)
  const task = useHostTask(taskId)
  return (
    <DeliveryCardView
      entries={event.entries}
      deliveryId={event.deliveryId}
      task={task}
      controls={interactive && !!taskId && latest === event.deliveryId}
    />
  )
}

/** The card itself, for a delivery from the host or one the person just asked for. */
export function DeliveryCardView({
  entries,
  deliveryId,
  task,
  controls,
}: {
  entries: readonly DeliveryEntry[]
  deliveryId: string
  task: Task | undefined
  controls: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const outcome = deliveryOutcome(entries)
  // Earlier tries at landing collapse to one line each, so the newest try's steps, and what failed, stay in view.
  const attempts = deliveryAttempts(entries)
  const latestTry = attempts.at(-1)
  const lines = latestTry?.lines ?? []
  const checks = checksStage(entries)
  const now = useNow(outcome === 'running')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<'ci' | 'checks' | 'retry-checks' | 'revert' | null>(null)
  const [queueOpen, setQueueOpen] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const place = task?.delivery ?? null
  const fixing = entries.at(-1)?.step === 'fixing'
  const others = entries.findLast((entry) => entry.step === 'merging')
  const batch = others?.step === 'merging' ? (others.with?.length ?? 0) : 0
  const returned = entries.findLast((entry) => entry.step === 'returned')
  const checksFailed = outcome === 'failed' && returned?.step === 'returned' && returned.reason === 'checks'
  const landedOn = entries.findLast((entry) => entry.step === 'landed')
  const pushed = entries.some((entry) => entry.step === 'landed' && entry.pushed)
  const act = (action: DeliveryAction) => {
    if (!task) return
    setBusy(true)
    void deliveryAction(invoke, task.id, action)
      .catch((error: unknown) => notifyError(errorText(error), t('Deliver')))
      .finally(() => setBusy(false))
  }
  // A failed card's own actions carry Retry; a step offers it only on a delivery handed back to its agent.
  const lastFailed = lines.findLastIndex((line) => line.state === 'failed' && !line.deploy)
  // Only what is live now can be rolled back: the newest live stage, not a preview a later stage built on.
  const lastLive = lines.findLastIndex((line) => line.deploy?.state === 'live')
  const failed = outcome === 'returned' || outcome === 'failed' || outcome === 'blocked'
  // Once it has landed, the deploy stages after it are what the card is doing, so they name it.
  const deploying = outcome === 'landed' ? deployPhase(entries) : null
  const title = deploying ? DEPLOY_TITLES[deploying] : DELIVERY_TITLES[outcome]
  const [rollingBack, setRollingBack] = useState<number | null>(null)
  const deploy = (stage: number, control: DeployControl) => {
    if (control === 'rollback' && rollingBack === null) return setRollingBack(stage)
    setRollingBack(null)
    act({ action: 'deploy', stage, do: control })
  }
  const phases = deliveryPhases(lines)
  const summary = outcome === 'landed' ? landedSummary(entries) : null
  const failure = failed ? deliveryFailure(lines) : null
  // A delivered card reads as one line until the person opens it; one whose CI or deploy failed stays open.
  const [expanded, setExpanded] = useState<boolean | null>(null)
  const open = expanded ?? !(summary && !summary.failed && deploying !== 'approval')
  const started = entries.findLast((entry) => entry.step === 'requested' || entry.step === 'retried') ?? entries[0]
  const elapsed =
    outcome === 'running' && started
      ? now - started.at
      : (summary?.ms ?? (started && entries.length > 1 ? entries.at(-1)!.at - started.at : undefined))
  const queued = controls && outcome === 'running' && place?.state === 'queued' ? place : null
  const ciRun = entries.findLast((entry) => entry.step === 'main-ci' && !!entry.url)
  const primary: ReactNode = !controls ? null : outcome === 'running' && !fixing ? (
    <Button
      size="xs"
      variant="secondary"
      className="flex-none"
      disabled={busy || place?.step === 'landing'}
      title={
        place?.step === 'landing'
          ? t('It is landing on main now; revert it once it has landed.')
          : t('Stop before it lands. The branch and its commits stay as they are.')
      }
      onClick={() => act({ action: 'stop' })}
    >
      <Square size={12} aria-hidden="true" />
      {t('Stop')}
    </Button>
  ) : outcome === 'failed' || outcome === 'blocked' ? (
    <Button size="xs" className="flex-none" disabled={busy} onClick={() => act({ action: 'fix' })}>
      <Wrench size={12} aria-hidden="true" />
      {t('Fix with agent')}
    </Button>
  ) : outcome === 'stopped' && task ? (
    <Button
      size="xs"
      variant="secondary"
      className="flex-none"
      disabled={busy}
      onClick={() => act({ action: 'retry' })}
    >
      <RotateCcw size={12} aria-hidden="true" />
      {t('Deliver again')}
    </Button>
  ) : outcome === 'landed' && !entries.some((entry) => entry.step === 'reverting') ? (
    <Button size="xs" variant="ghost" className="flex-none" disabled={busy} onClick={() => setConfirm('revert')}>
      <Undo2 size={12} aria-hidden="true" />
      {t('Revert')}
    </Button>
  ) : null
  const tone =
    failed || deploying === 'failed' || summary?.failed
      ? 'text-bad'
      : outcome === 'landed' && !deploying
        ? 'text-ok'
        : 'text-muted-foreground'
  return (
    <section
      className="@container my-2 rounded-(--radius-s) border border-line px-3 py-2 text-control"
      aria-label={t(title)}
      data-delivery-card={deliveryId}
      data-delivery-outcome={outcome}
    >
      <div className="flex min-w-0 items-center gap-2" data-delivery-header>
        <span className={cn('flex min-w-0 flex-1 items-center gap-2 font-medium', tone)}>
          {outcome === 'running' ? (
            <LoaderCircle size={14} className="flex-none motion-safe:animate-spin" aria-hidden="true" />
          ) : failed ? (
            <CircleX size={14} className="flex-none" aria-hidden="true" />
          ) : (
            <GitMerge size={14} className="flex-none" aria-hidden="true" />
          )}
          <span className="truncate">{t(title)}</span>
          {queued && (
            <span className="flex-none text-caption font-normal text-muted-foreground">
              · {queued.position > 1 ? t('{2} in line', { 2: ordinal(queued.position) }) : t('Next in line')}
            </span>
          )}
        </span>
        {phases.length > 0 && <PhaseDots phases={phases} />}
        {elapsed !== undefined && elapsed > 0 && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums" title={t('Elapsed')}>
            {stepDuration(elapsed)}
          </span>
        )}
        {primary}
      </div>
      {failure && <FailureDigest failure={failure} />}
      {summary && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="mt-1 h-auto w-full min-w-0 justify-start gap-1.5 px-0 text-left font-normal text-muted-foreground hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent dark:hover:bg-transparent"
          aria-expanded={open}
          title={open ? t('Hide steps') : t('Show steps')}
          onClick={() => setExpanded(!open)}
          data-delivery-summary
        >
          {open ? (
            <ChevronDown size={12} className="flex-none" aria-hidden="true" />
          ) : (
            <ChevronRight size={12} className="flex-none" aria-hidden="true" />
          )}
          <span className="min-w-0 truncate">
            {[
              t(summary.label, summary.values),
              ...(summary.ms ? [stepDuration(summary.ms)] : []),
              ...(summary.after ? [t(summary.after.label, summary.after.values)] : []),
            ].join(' · ')}
          </span>
        </Button>
      )}
      {open && (
        <ol className="m-0 mt-1.5 list-none space-y-1 p-0" aria-live="polite">
          {attempts.slice(0, -1).map((attempt, index) => (
            <EarlierAttempt key={index} attempt={attempt} now={now} />
          ))}
          {latestTry?.label && (
            <li className="pt-0.5 text-caption font-medium text-muted-foreground" data-delivery-attempt="latest">
              {t(latestTry.label.label, latestTry.label.values)}
            </li>
          )}
          {phases.map((phase) => (
            <PhaseRow key={phase.key} phase={phase} now={now}>
              {phase.lines.map((line) => {
                const index = lines.indexOf(line)
                return (
                  <StepLine
                    key={index}
                    line={line}
                    now={now}
                    controls={controls && !busy}
                    onSkip={(skip) => setConfirm(skip)}
                    onDeploy={
                      controls && !busy && line.deploy ? (control) => deploy(line.deploy!.stage, control) : undefined
                    }
                    canRollBack={index === lastLive}
                    onRetry={
                      line.state === 'failed' && controls && !fixing && outcome === 'returned' && index === lastFailed
                        ? () => act({ action: 'retry' })
                        : undefined
                    }
                  />
                )
              })}
            </PhaseRow>
          ))}
        </ol>
      )}
      {outcome === 'running' && task?.hold?.kind === 'command' && (
        <div
          className="mt-1.5 flex items-center gap-1.5 text-caption text-muted-foreground"
          role="status"
          data-delivery-wait=""
        >
          <Clock size={12} className="flex-none" aria-hidden="true" />
          <span className="min-w-0 truncate">{holdWaitText(task.hold, t, now).line}</span>
        </div>
      )}
      {controls && checks && task && (
        <ChecksSetup
          stage={checks}
          act={(action) =>
            deliveryAction(invoke, task.id, action)
              .then(() => {})
              .catch((error: unknown) => notifyError(errorText(error), t('Deliver')))
          }
        />
      )}
      {controls && !checks && (open || failed) && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" data-delivery-actions>
          {outcome === 'running' && !fixing && (
            <>
              {place?.state === 'queued' && place.position > 1 && (
                <Button size="xs" variant="ghost" disabled={busy} onClick={() => act({ action: 'move', position: 1 })}>
                  {t('Move to front')}
                </Button>
              )}
              {place && (
                <Button size="xs" variant="ghost" onClick={() => setQueueOpen(true)}>
                  <ListOrdered size={12} aria-hidden="true" />
                  {t('Deliver queue')}
                </Button>
              )}
              {place?.state === 'queued' && (
                <Button size="xs" variant="ghost" onClick={() => setPreviewing(true)}>
                  <FileDiff size={12} aria-hidden="true" />
                  {t('Preview landing')}
                </Button>
              )}
            </>
          )}
          {(outcome === 'failed' || outcome === 'blocked') && (
            <>
              <Button size="xs" variant="secondary" disabled={busy} onClick={() => act({ action: 'retry' })}>
                <RotateCcw size={12} aria-hidden="true" />
                {t('Retry')}
              </Button>
              {checksFailed && (
                <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirm('retry-checks')}>
                  {t('Land without checks')}
                </Button>
              )}
            </>
          )}
          {outcome === 'landed' && ciRun?.step === 'main-ci' && ciRun.url && (
            <a
              className="inline-flex items-center gap-1 text-caption text-muted-foreground hover:text-foreground"
              href={ciRun.url}
              target="_blank"
              rel="noreferrer"
            >
              {t('CI run')}
              <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
          {/* While it can still be reviewed: under way, or going back for another try. */}
          {task && outcome !== 'landed' && outcome !== 'reverted' && <PreLandReviewSwitch projectId={task.projectId} />}
        </div>
      )}
      <SkipConfirm
        what={confirm}
        batch={batch}
        pushed={pushed}
        branch={landedOn?.step === 'landed' ? landedOn.branch : 'main'}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const what = confirm
          setConfirm(null)
          if (what === 'ci' || what === 'checks') act({ action: 'skip', skip: what })
          else if (what === 'retry-checks') act({ action: 'retry', skip: 'checks' })
          else if (what === 'revert') act({ action: 'revert' })
        }}
      />
      <AlertDialog open={rollingBack !== null} onOpenChange={(open) => !open && setRollingBack(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('Roll back this deploy?')}</AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'The provider goes back to the deployment that was live before this one. Main keeps the landed commits.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => rollingBack !== null && deploy(rollingBack, 'rollback')}>
              {t('Roll back')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {queueOpen && <DeliveryQueueDialog open onOpenChange={setQueueOpen} highlight={task?.id} />}
      {previewing && task && (
        <LandingPreviewDialog target={{ threadId: task.id }} onOpenChange={(open) => setPreviewing(open)} />
      )}
    </section>
  )
}

/** Each part of the delivery as a dot, coloured by how it stands; parts not reached yet stay hollow. */
function PhaseDots({ phases }: { phases: DeliveryPhase[] }) {
  const done = phases.filter((phase) => phase.state === 'done' || phase.state === 'warning').length
  return (
    <span
      className="hidden flex-none items-center gap-1 @[20rem]:flex"
      role="img"
      aria-label={t('{0} of {1} parts done', { 0: done, 1: DELIVERY_PHASES.length })}
      data-delivery-progress
    >
      {DELIVERY_PHASES.map((key) => {
        const state = phases.find((phase) => phase.key === key)?.state
        return (
          <span
            key={key}
            className={cn(
              'size-1.5 rounded-full',
              state === 'failed'
                ? 'bg-bad'
                : state === 'live'
                  ? 'bg-foreground motion-safe:animate-pulse'
                  : state === 'warning'
                    ? 'bg-warn'
                    : state === 'done'
                      ? 'bg-ok'
                      : 'border border-line',
            )}
          />
        )
      })}
    </span>
  )
}

/** One part of the delivery as one line with how long it took; the part under way, or one that failed, opens. */
function PhaseRow({ phase, now, children }: { phase: DeliveryPhase; now: number; children: ReactNode }) {
  const [shown, setShown] = useState<boolean | null>(null)
  const open = shown ?? (phase.state === 'live' || phase.state === 'failed')
  const live = phase.lines.findLast((line) => line.state === 'live')
  const ms = phase.end !== undefined ? phase.end - phase.at : phase.state === 'live' ? now - phase.at : undefined
  return (
    <li className="min-w-0" data-delivery-phase={phase.key} data-phase-state={phase.state}>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className={cn(
          'h-auto w-full min-w-0 justify-start gap-2 px-0 text-left font-normal hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent dark:hover:bg-transparent',
          phase.state === 'failed'
            ? 'text-bad'
            : phase.state === 'warning'
              ? 'text-warn'
              : phase.state === 'live'
                ? 'text-foreground'
                : 'text-muted-foreground',
        )}
        aria-expanded={open}
        onClick={() => setShown(!open)}
      >
        {phase.state === 'live' ? (
          <LoaderCircle size={13} className="flex-none motion-safe:animate-spin" aria-hidden="true" />
        ) : phase.state === 'failed' ? (
          <CircleX size={13} className="flex-none" aria-hidden="true" />
        ) : phase.state === 'warning' ? (
          <TriangleAlert size={13} className="flex-none" aria-hidden="true" />
        ) : (
          <Check size={13} className="flex-none" aria-hidden="true" />
        )}
        <span className="flex-none font-medium">{t(phase.title)}</span>
        {live && !open && <span className="min-w-0 truncate text-muted-foreground">{t(live.label, live.values)}</span>}
        <span className="flex-1" />
        {ms !== undefined && ms > 0 && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums">{stepDuration(ms)}</span>
        )}
        {open ? (
          <ChevronDown size={12} className="flex-none text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight size={12} className="flex-none text-muted-foreground" aria-hidden="true" />
        )}
      </Button>
      {open && (
        <>
          {phase.lines.length > 0 && <ol className="m-0 mt-1 ml-5 list-none space-y-1 p-0">{children}</ol>}
          {phase.notes.map((note) => (
            <p key={note} className="m-0 mt-1 ml-5 text-caption text-muted-foreground">
              {t(note)}
            </p>
          ))}
        </>
      )}
    </li>
  )
}

/** A failure, first on the card: which step failed, the end of its log, and the files it names. */
function FailureDigest({ failure }: { failure: DeliveryFailure }) {
  return (
    <div className="mt-1.5 rounded-(--radius-s) bg-bad/5 px-2 py-1.5" role="alert" data-delivery-failure>
      <p className="m-0 flex min-w-0 items-center gap-1.5 text-bad">
        <CircleX size={13} className="flex-none" aria-hidden="true" />
        <span className="min-w-0 truncate">
          {t(failure.line.label, failure.line.values)}
          {failure.line.qualifier ? ` · ${failure.line.qualifier}` : ''}
        </span>
      </p>
      {failure.files.length > 0 && (
        <ul className="m-0 mt-1 flex list-none flex-wrap gap-1 p-0" aria-label={t('Files')}>
          {failure.files.map((file) => (
            <li
              key={file}
              className="max-w-full truncate rounded-full bg-fill px-2 py-0.5 font-mono text-caption"
              title={file}
            >
              {file}
            </li>
          ))}
        </ul>
      )}
      {failure.excerpt && (
        <pre className="m-0 mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-caption text-muted-foreground">
          {failure.excerpt}
        </pre>
      )}
    </div>
  )
}

/** A try a later one replaced, as one line saying how it ended; opening it shows its steps. */
function EarlierAttempt({ attempt, now }: { attempt: DeliveryAttemptView; now: number }) {
  const [open, setOpen] = useState(false)
  const label = attempt.label ? t(attempt.label.label, attempt.label.values) : ''
  const failed = attempt.outcome?.state === 'failed'
  return (
    <li className="min-w-0" data-delivery-attempt="earlier">
      <span className={cn('flex min-w-0 items-center gap-2', failed ? 'text-bad' : 'text-muted-foreground')}>
        {failed ? (
          <CircleX size={13} className="flex-none" aria-hidden="true" />
        ) : (
          <Check size={13} className="flex-none" aria-hidden="true" />
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-auto min-w-0 justify-start gap-1 px-0 text-left font-normal text-inherit hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent dark:hover:bg-transparent"
          aria-expanded={open}
          title={open ? t('Hide steps') : t('Show steps')}
          onClick={() => setOpen(!open)}
        >
          <span className="min-w-0 truncate">
            {attempt.outcome ? t('{0}: {1}', { 0: label, 1: t(attempt.outcome.label, attempt.outcome.values) }) : label}
          </span>
          {open ? (
            <ChevronDown size={12} className="flex-none" aria-hidden="true" />
          ) : (
            <ChevronRight size={12} className="flex-none" aria-hidden="true" />
          )}
        </Button>
      </span>
      {open && (
        <ol className="m-0 mt-1 ml-5 list-none space-y-1 p-0">
          {attempt.lines.map((line, index) => (
            <StepLine key={index} line={line} now={now} controls={false} onSkip={() => {}} />
          ))}
        </ol>
      )}
    </li>
  )
}

/** What a deploy stage lets the person do where it stands: production waits for a click, a failure offers a fix. */
function DeployControls({
  state,
  canRollBack,
  onDeploy,
}: {
  state: NonNullable<DeliveryLine['deploy']>['state']
  canRollBack: boolean
  onDeploy: (control: DeployControl) => void
}) {
  if (state === 'approval')
    return (
      <span className="flex flex-none items-center gap-1">
        <Button size="xs" onClick={() => onDeploy('approve')}>
          {t('Deploy')}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => onDeploy('skip')}>
          {t('Skip')}
        </Button>
      </span>
    )
  if (state === 'failed')
    return (
      <span className="flex flex-none items-center gap-1">
        <Button size="xs" variant="secondary" onClick={() => onDeploy('fix')}>
          <Wrench size={12} aria-hidden="true" />
          {t('Fix with agent')}
        </Button>
        <Button size="xs" variant="ghost" onClick={() => onDeploy('retry')}>
          <RotateCcw size={12} aria-hidden="true" />
          {t('Retry')}
        </Button>
      </span>
    )
  if (state === 'live' && canRollBack)
    return (
      <Button size="xs" variant="ghost" className="flex-none" onClick={() => onDeploy('rollback')}>
        <Undo2 size={12} aria-hidden="true" />
        {t('Roll back')}
      </Button>
    )
  if (state === 'rolled-back')
    return (
      <Button size="xs" variant="ghost" className="flex-none" onClick={() => onDeploy('retry')}>
        <RotateCcw size={12} aria-hidden="true" />
        {t('Deploy again')}
      </Button>
    )
  if (state === 'waiting')
    return (
      <Button size="xs" variant="ghost" className="flex-none" onClick={() => onDeploy('skip')}>
        {t('Skip')}
      </Button>
    )
  return null
}

/** One step: its words, how long it took or has run, what the person may do there, and its full output on demand. */
function StepLine({
  line,
  now,
  controls,
  onSkip,
  onRetry,
  onDeploy,
  canRollBack = false,
}: {
  line: DeliveryLine
  now: number
  controls: boolean
  onSkip: (skip: DeliverySkip) => void
  onRetry?: () => void
  /** A deploy stage's controls: approve, retry, fix, roll back or skip, as its state allows. */
  onDeploy?: (control: DeployControl) => void
  canRollBack?: boolean
}) {
  const ws = useWorkspace()
  const [open, setOpen] = useState(false)
  const time =
    line.state === 'live' ? stepDuration(now - line.at) : line.ms !== undefined ? stepDuration(line.ms) : null
  const label = t(line.label, line.values)
  return (
    <li className="min-w-0" data-delivery-step={line.step} data-step-state={line.state}>
      <span
        className={cn(
          'flex min-w-0 items-center gap-2',
          line.state === 'failed'
            ? 'text-bad'
            : line.state === 'warning'
              ? 'text-warn'
              : line.state === 'live'
                ? ''
                : 'text-muted-foreground',
        )}
      >
        {line.deploy?.state === 'approval' ? (
          <CirclePause size={13} className="flex-none" aria-hidden="true" />
        ) : line.state === 'live' ? (
          <LoaderCircle size={13} className="flex-none motion-safe:animate-spin" aria-hidden="true" />
        ) : line.state === 'failed' ? (
          <CircleX size={13} className="flex-none" aria-hidden="true" />
        ) : line.state === 'warning' ? (
          <TriangleAlert size={13} className="flex-none" aria-hidden="true" />
        ) : (
          <Check size={13} className="flex-none" aria-hidden="true" />
        )}
        {line.output ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="h-auto min-w-0 justify-start gap-1 px-0 text-left font-normal text-inherit hover:bg-transparent hover:text-foreground aria-expanded:bg-transparent dark:hover:bg-transparent"
            aria-expanded={open}
            title={open ? t('Hide output') : t('Show output')}
            onClick={() => setOpen(!open)}
          >
            <span className="min-w-0 truncate">{label}</span>
            {line.qualifier && <span className="flex-none text-muted-foreground">· {line.qualifier}</span>}
            {open ? (
              <ChevronDown size={12} className="flex-none" aria-hidden="true" />
            ) : (
              <ChevronRight size={12} className="flex-none" aria-hidden="true" />
            )}
          </Button>
        ) : (
          <>
            <span className="min-w-0 truncate">{label}</span>
            {line.qualifier && <span className="flex-none text-muted-foreground">· {line.qualifier}</span>}
          </>
        )}
        {time && <span className="flex-none text-caption text-muted-foreground tabular-nums">· {time}</span>}
        {line.cost && (
          <span className="flex-none text-caption text-muted-foreground tabular-nums" title={t('What the review cost')}>
            · {line.cost}
          </span>
        )}
        <span className="flex-1" />
        {line.url && (
          <a
            className="inline-flex flex-none items-center gap-1 text-caption text-muted-foreground hover:text-foreground"
            href={line.url}
            target="_blank"
            rel="noreferrer"
          >
            {t(line.urlLabel ?? 'CI run')}
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        )}
        {controls && line.state === 'live' && line.skip && (
          <Button size="xs" variant="ghost" className="flex-none" onClick={() => onSkip(line.skip!)}>
            <SkipForward size={12} aria-hidden="true" />
            {line.skip === 'ci' ? t('Land without waiting for CI') : t('Land without checks')}
          </Button>
        )}
        {line.deploy?.logs && (
          <a
            className="inline-flex flex-none items-center gap-1 text-caption text-muted-foreground hover:text-foreground"
            href={line.deploy.logs}
            target="_blank"
            rel="noreferrer"
          >
            {t('Provider log')}
            <ExternalLink size={11} aria-hidden="true" />
          </a>
        )}
        {onDeploy && line.deploy && (
          <DeployControls state={line.deploy.state} canRollBack={canRollBack} onDeploy={onDeploy} />
        )}
        {onRetry && (
          <Button size="xs" variant="ghost" className="flex-none" onClick={onRetry}>
            <RotateCcw size={12} aria-hidden="true" />
            {t('Retry')}
          </Button>
        )}
      </span>
      {line.links?.length ? (
        <span className="mt-0.5 ml-5 flex min-w-0 flex-wrap gap-x-3" data-delivery-links>
          {line.links.map((link) => (
            <Button
              key={link.taskId}
              type="button"
              variant="link"
              size="xs"
              className="h-auto max-w-full min-w-0 px-0 text-caption"
              title={t('Open thread')}
              onClick={() => openThread(ws, link.taskId)}
            >
              <span className="truncate">{link.title}</span>
            </Button>
          ))}
        </span>
      ) : null}
      {line.detail && (
        <pre className="m-0 mt-1 ml-5 max-h-40 overflow-auto whitespace-pre-wrap break-words text-caption text-muted-foreground">
          {/* Each line is a sentence to translate or a file name, which stays as it is. */}
          {line.detail
            .split('\n')
            .map((part) => t(part))
            .join('\n')}
        </pre>
      )}
      {open && line.output && (
        <pre
          className="m-0 mt-1 ml-5 max-h-60 overflow-auto rounded-(--radius-s) bg-fill px-2 py-1.5 whitespace-pre-wrap break-words font-mono text-caption text-muted-foreground"
          data-step-output
        >
          {line.output}
        </pre>
      )}
    </li>
  )
}

/** Skipping and reverting both need the person to read what they risk first. */
function SkipConfirm({
  what,
  batch,
  pushed,
  branch,
  onCancel,
  onConfirm,
}: {
  what: 'ci' | 'checks' | 'retry-checks' | 'revert' | null
  batch: number
  pushed: boolean
  branch: string
  onCancel: () => void
  onConfirm: () => void
}) {
  const copy: Record<NonNullable<typeof what>, { title: string; body: ReactNode; action: string }> = {
    ci: {
      title: t('Land without waiting for CI?'),
      body: (
        <>
          {t(
            'Main moves before CI says whether this change passes. If CI would have failed, main is broken for everyone until it is fixed or reverted.',
          )}{' '}
          {batch === 1
            ? t('The other thread landing with it lands without CI too.')
            : batch > 1 && t('The {0} other threads landing with it land without CI too.', { 0: batch })}{' '}
          {t('The card and the landing record that you skipped it.')}
        </>
      ),
      action: t('Land without CI'),
    },
    checks: {
      title: t('Land without checks?'),
      body: (
        <>
          {t(
            'Main moves without the project’s checks on this change. If they would have failed, main is broken for everyone until it is fixed or reverted.',
          )}{' '}
          {batch === 1
            ? t('The other thread landing with it lands without checks too.')
            : batch > 1 && t('The {0} other threads landing with it land without checks too.', { 0: batch })}{' '}
          {t('The card and the landing record that you skipped them.')}
        </>
      ),
      action: t('Land without checks'),
    },
    'retry-checks': {
      title: t('Land without checks?'),
      body: (
        <>
          {t(
            'The checks failed on this change. Landing without them puts that failure on main for everyone until it is fixed or reverted.',
          )}{' '}
          {t(
            'A new commit on the thread brings the checks back. The card and the merge commit record that you skipped them.',
          )}
        </>
      ),
      action: t('Land without checks'),
    },
    revert: {
      title: t('Revert this landing?'),
      body: pushed
        ? t(
            'Ramu adds a commit on {0} that takes this thread’s change back and pushes it. Work that landed after it stays. The thread opens again.',
            { 0: branch },
          )
        : t(
            'Ramu adds a commit on {0} that takes this thread’s change back. Work that landed after it stays. The thread opens again.',
            { 0: branch },
          ),
      action: t('Revert'),
    },
  }
  const shown = what ? copy[what] : null
  return (
    <AlertDialog open={!!what} onOpenChange={(open) => !open && onCancel()}>
      {shown && (
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{shown.title}</AlertDialogTitle>
            <AlertDialogDescription>{shown.body}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('Cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onConfirm}>
              {shown.action}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  )
}

/** The time now, ticking each second while `live`, for a step's elapsed time. */
function useNow(live: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!live) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [live])
  return now
}
