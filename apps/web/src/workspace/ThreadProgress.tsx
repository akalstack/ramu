import { useState } from 'react'
import {
  DELIVERY_STEP_LABELS,
  NEXT_ACTION_LABELS,
  PROGRESS_STEPS,
  nextAction,
  progressStep,
  threadLifecycle,
  type NextAction,
} from '@ramu/shared/chat/threadLifecycle'
import { ordinal } from '@ramu/shared/i18n'
import type { Task } from '@ramu/shared/types'
import { cn } from 'cn'
import { GitMerge } from '@/icons'
import { Button } from '@/components/desktop-button'
import { Notice } from '@/components/notice'
import { RowButton } from '@/components/row-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { notifyError } from '../chat/Notifications'
import { showPullRequest } from '../git/PullRequestsPage'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { openThread } from '../navigation/openThread'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'

const STEP_LABELS = { running: 'Running', verified: 'Verified', delivered: 'Delivered' } as const

/** Whether the thread has work of its own to review or deliver: its own branch, or checks Ramu saw pass. */
const hasOwnWork = (task: Task) => !!task.branch || !!task.lifecycle?.verified || !!task.pullRequest

/** Brings the question or approval the thread waits on into view, else the message box. */
function focusAnswer() {
  const request = document.querySelector<HTMLElement>('.task-pane [data-question-request], [data-question-request]')
  if (request) {
    request.scrollIntoView({ block: 'nearest' })
    request.querySelector<HTMLElement>('button, input, textarea')?.focus()
    return
  }
  document.querySelector<HTMLElement>('[data-composer-input]')?.focus()
}

/**
 * The header's progress line, **Running → Verified → Delivered** with the current step bold, and the one next action:
 * **Answer**, **Review changes**, **Deliver**, **Open PR** or **Archive**. While it waits in a line to deliver, the line's
 * place opens the line itself.
 */
export function ThreadProgress({ task, readOnly }: { task: Task; readOnly: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  const current = progressStep(lifecycle)
  if (!current) return null
  const action = readOnly ? null : nextAction(lifecycle, hasOwnWork(task))
  const run = (label: string, work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  const act = (next: NextAction) => {
    const label = t(NEXT_ACTION_LABELS[next])
    if (next === 'answer') return focusAnswer()
    if (next === 'review') return ws.setSidebar('scm')
    if (next === 'open-pr') {
      const url = lifecycle.delivered?.url
      if (url) showPullRequest(ws, url, false)
      return
    }
    if (next === 'deliver') return run(label, () => invoke('threads.deliver', task.id))
    run(label, async () => {
      await invoke('tasks.archive', task.id, true)
      ws.forgetTask(task.id)
      offerThreadUndo('archived', 1, () => invoke('tasks.archive', task.id, false))
    })
  }
  return (
    <span className="flex flex-none items-center gap-2 no-drag [-webkit-app-region:no-drag]">
      <span
        className="hidden items-center gap-1 text-caption text-muted-foreground xl:flex"
        aria-label={t('Progress: {0}', { 0: t(STEP_LABELS[current]) })}
      >
        {PROGRESS_STEPS.map((step, index) => (
          <span key={step} className="flex items-center gap-1" aria-hidden="true">
            {index > 0 && <span>→</span>}
            <span className={cn(step === current && 'font-medium text-foreground')}>{t(STEP_LABELS[step])}</span>
          </span>
        ))}
      </span>
      {task.delivery && <DeliveryLine task={task} />}
      {action && (
        <Button
          size="xs"
          variant={action === 'archive' ? 'ghost' : 'secondary'}
          disabled={busy}
          onClick={() => act(action)}
        >
          {t(NEXT_ACTION_LABELS[action])}
        </Button>
      )}
    </span>
  )
}

/** The thread's place in its repository's line to deliver, opening the line: each thread in order with its step. */
function DeliveryLine({ task }: { task: Task }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const place = task.delivery!
  const line = ws.tasks
    .filter((other) => other.projectId === task.projectId && other.delivery)
    .sort((a, b) => a.delivery!.position - b.delivery!.position || a.lastActiveAt - b.lastActiveAt)
  const stepOf = (other: Task) =>
    other.delivery!.state === 'landing' && other.delivery!.step
      ? t(DELIVERY_STEP_LABELS[other.delivery!.step])
      : t('In line to deliver · {2}', { 2: ordinal(other.delivery!.position) })
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={250}
        render={
          <Button
            variant="ghost"
            size="xs"
            className="h-6 min-h-6 gap-1 px-1.5 text-caption font-normal text-muted-foreground"
          />
        }
      >
        <GitMerge size={12} aria-hidden="true" />
        {stepOf(task)}
      </PopoverTrigger>
      <PopoverContent
        side="bottom"
        align="start"
        sideOffset={6}
        className="w-[300px] max-w-[calc(100vw-24px)] gap-1 rounded-(--radius-m) border border-edge bg-card p-2 text-control shadow-(--shadow-float) ring-0"
      >
        <p className="m-0 px-1 pb-1 text-caption text-muted-foreground">
          {t('Ramu delivers one thread at a time per repository.')}
        </p>
        <ol className="m-0 flex list-none flex-col p-0">
          {line.map((other) => (
            <li key={other.id}>
              <RowButton
                size="sm"
                aria-current={other.id === task.id ? 'true' : undefined}
                className={cn(other.id === task.id && 'font-medium text-foreground')}
                onClick={() => openThread(ws, host, other.id)}
              >
                <span className="w-4 flex-none text-right text-caption text-muted-foreground">
                  {other.delivery!.position}
                </span>
                <span className="min-w-0 flex-1 truncate">{other.title}</span>
                <span className="flex-none text-caption text-muted-foreground">
                  {other.delivery!.state === 'landing' ? stepOf(other) : t('Waiting')}
                </span>
              </RowButton>
            </li>
          ))}
        </ol>
        {place.position > 1 && (
          <p className="m-0 px-1 pt-1 text-caption text-muted-foreground">
            {t('It delivers by itself when the threads ahead of it are done.')}
          </p>
        )}
      </PopoverContent>
    </Popover>
  )
}

/**
 * A delivery that went back to the thread: the conflicting files and the thread whose landed work is on the other side,
 * or the check that failed. The thread already has it; it joins the line again by itself once its fixing turn ends.
 */
export function DeliveryReturnNotice({ task }: { task: Task | undefined }) {
  useLanguage()
  const ws = useWorkspace()
  const { id: host } = useHost()
  const returned = task?.deliveryReturn
  if (!task || !returned || task.delivery) return null
  const files = returned.files.slice(0, 5).join(', ')
  const more = returned.files.length > 5 ? ` ${t('and {0} more', { 0: returned.files.length - 5 })}` : ''
  return (
    <div className="mx-auto mb-2 w-full max-w-(--chat-column-width) px-4">
      <Notice
        tone="warn"
        role="status"
        title={
          returned.reason === 'conflict'
            ? returned.owner
              ? t('Delivering conflicts with "{0}"', { 0: returned.owner.title })
              : t('Delivering conflicts with main')
            : t('A check failed while delivering')
        }
        actions={
          returned.owner ? (
            <Button size="xs" variant="secondary" onClick={() => openThread(ws, host, returned.owner!.taskId)}>
              {t('Open thread')}
            </Button>
          ) : undefined
        }
      >
        {returned.reason === 'conflict'
          ? t('In {0}: {1}. The thread is fixing it and joins the line again by itself.', {
              0: returned.repo,
              1: `${files}${more}`,
            })
          : t('{0} failed in {1}. The thread is fixing it and joins the line again by itself.', {
              0: returned.command ?? '',
              1: returned.repo,
            })}
      </Notice>
    </div>
  )
}
