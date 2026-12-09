import { useState } from 'react'
import {
  DELIVERY_STEP_LABELS,
  NEXT_ACTION_LABELS,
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
import { deliverThread, hasOwnWork } from './deliverThread'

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
 * The header's one next action beside the lifecycle chip, which already names the step: **Answer**, **Reply**,
 * **Continue**, **Resume goal**, **Review
 * changes**, **Deliver**, **Open PR** or **Archive**. While it waits in a line to deliver, the line's place opens the
 * line itself.
 */
export function ThreadProgress({ task, readOnly }: { task: Task; readOnly: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  const current = progressStep(lifecycle)
  if (!current) return null
  // Deliver is the main part of the header's Commit & Push control, so it is not offered twice.
  const next = readOnly ? null : nextAction(lifecycle, hasOwnWork(task))
  const action = next === 'deliver' ? null : next
  const delivered = lifecycle.delivered
  const landed = delivered?.via === 'merged' && !delivered.url && delivered.commit ? delivered : null
  const run = (label: string, work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  const act = (next: NextAction) => {
    const label = t(NEXT_ACTION_LABELS[next])
    // A blocked goal resumes when the person's message reaches the thread, so Reply starts at the message box.
    if (next === 'answer' || next === 'reply') return focusAnswer()
    if (next === 'resume' || next === 'continue') {
      const state = ws.taskUi[task.id]
      const view =
        state?.views.find((entry) => entry.id === state.activeAgentViewId) ??
        state?.views.filter((entry) => entry.kind === 'agent').at(-1)
      // Without its chat open there is no session to resume here; the message box resumes it with a reply.
      if (view?.kind !== 'agent') return focusAnswer()
      return run(label, () => invoke('agent.goal.control', view.sessionId, 'resume'))
    }
    if (next === 'review') return ws.setSidebar('scm')
    if (next === 'open-pr') {
      const url = lifecycle.delivered?.url
      if (url) showPullRequest(ws, url, false)
      return
    }
    if (next === 'deliver') return run(label, () => deliverThread(invoke, task.id))
    run(label, async () => {
      await invoke('tasks.archive', task.id, true)
      ws.forgetTask(task.id)
      offerThreadUndo('archived', 1, () => invoke('tasks.archive', task.id, false))
    })
  }
  return (
    <span className="flex flex-none items-center gap-2 no-drag [-webkit-app-region:no-drag]">
      {task.delivery && <DeliveryLine task={task} />}
      {!task.delivery && landed && (
        <span
          className="inline-flex flex-none items-center gap-1 text-caption text-ok"
          title={t('Commit {0}', { 0: landed.commit! })}
        >
          <GitMerge size={12} aria-hidden="true" />
          {t('Landed on {0} as {1}', { 0: landed.branch ?? 'main', 1: landed.commit!.slice(0, 7) })}
        </span>
      )}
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
        className="w-[300px] max-w-[calc(100vw-24px)] gap-1 rounded-(--radius-m) bg-card p-2 text-control shadow-(--shadow-float) ring-0"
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
                onClick={() => openThread(ws, other.id)}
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
