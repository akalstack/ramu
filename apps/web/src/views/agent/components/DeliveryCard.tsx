import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import {
  DELIVERY_TITLES,
  checksStage,
  deliveryLines,
  deliveryOutcome,
  stepDuration,
  type DeliveryLine,
} from '@ramu/shared/chat/deliveryTimeline'
import { ordinal } from '@ramu/shared/i18n'
import type { DeliveryAction, DeliveryEntry, DeliverySkip } from '@ramu/shared/ship'
import type { AgentEvent, Task } from '@ramu/shared/types'
import { cn } from 'cn'
import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleX,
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
  const lines = deliveryLines(entries)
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
  const lastFailed = lines.findLastIndex((line) => line.state === 'failed')
  const failed = outcome === 'returned' || outcome === 'failed' || outcome === 'blocked'
  return (
    <section
      className="my-2 rounded-(--radius-s) border border-line px-3 py-2 text-control"
      aria-label={t(DELIVERY_TITLES[outcome])}
      data-delivery-card={deliveryId}
      data-delivery-outcome={outcome}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2 font-medium',
            failed ? 'text-bad' : outcome === 'landed' ? 'text-ok' : 'text-muted-foreground',
          )}
        >
          <GitMerge size={14} className="flex-none" aria-hidden="true" />
          <span className="truncate">{t(DELIVERY_TITLES[outcome])}</span>
        </span>
        {controls && outcome === 'running' && place && place.state === 'queued' && (
          <span className="flex-none text-caption text-muted-foreground">
            {place.position > 1 ? t('{2} in line', { 2: ordinal(place.position) }) : t('Next in line')}
          </span>
        )}
      </div>
      <ol className="m-0 mt-1.5 list-none space-y-1 p-0" aria-live="polite">
        {lines.map((line, index) => (
          <StepLine
            key={index}
            line={line}
            now={now}
            controls={controls && !busy}
            onSkip={(skip) => setConfirm(skip)}
            onRetry={
              line.state === 'failed' && controls && !fixing && outcome === 'returned' && index === lastFailed
                ? () => act({ action: 'retry' })
                : undefined
            }
          />
        ))}
      </ol>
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
      {controls && !checks && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" data-delivery-actions>
          {outcome === 'running' && !fixing && (
            <>
              <Button
                size="xs"
                variant="secondary"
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
              <Button size="xs" disabled={busy} onClick={() => act({ action: 'fix' })}>
                <Wrench size={12} aria-hidden="true" />
                {t('Fix with agent')}
              </Button>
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
          {outcome === 'stopped' && task && (
            <Button size="xs" variant="secondary" disabled={busy} onClick={() => act({ action: 'retry' })}>
              <RotateCcw size={12} aria-hidden="true" />
              {t('Deliver again')}
            </Button>
          )}
          {outcome === 'landed' && !entries.some((entry) => entry.step === 'reverting') && (
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => setConfirm('revert')}>
              <Undo2 size={12} aria-hidden="true" />
              {t('Revert')}
            </Button>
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
      {queueOpen && <DeliveryQueueDialog open onOpenChange={setQueueOpen} highlight={task?.id} />}
      {previewing && task && (
        <LandingPreviewDialog target={{ threadId: task.id }} onOpenChange={(open) => setPreviewing(open)} />
      )}
    </section>
  )
}

/** One step: its words, how long it took or has run, what the person may do there, and its full output on demand. */
function StepLine({
  line,
  now,
  controls,
  onSkip,
  onRetry,
}: {
  line: DeliveryLine
  now: number
  controls: boolean
  onSkip: (skip: DeliverySkip) => void
  onRetry?: () => void
}) {
  const ws = useWorkspace()
  const [open, setOpen] = useState(line.state === 'failed' && !!line.output)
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
        {line.state === 'live' ? (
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
            {open ? (
              <ChevronDown size={12} className="flex-none" aria-hidden="true" />
            ) : (
              <ChevronRight size={12} className="flex-none" aria-hidden="true" />
            )}
          </Button>
        ) : (
          <span className="min-w-0 truncate">{label}</span>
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
