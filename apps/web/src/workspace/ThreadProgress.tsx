import { useState } from 'react'
import {
  NEXT_ACTION_LABELS,
  nextAction,
  progressStep,
  threadLifecycle,
  type NextAction,
} from '@ramu/shared/chat/threadLifecycle'
import type { Task } from '@ramu/shared/types'
import { GitMerge } from '@/icons'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { showPullRequest } from '../git/PullRequestsPage'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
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
 * changes**, **Deliver**, **Open PR** or **Archive**. While it delivers, the header's Deliver control says where it stands
 * instead.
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
