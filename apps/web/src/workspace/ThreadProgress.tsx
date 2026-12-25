import { useState } from 'react'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import {
  NEXT_ACTION_LABELS,
  nextAction,
  progressStep,
  pullRequestRepo,
  threadLifecycle,
  type NextAction,
} from '@ramu/shared/chat/threadLifecycle'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { openCreatePullRequest } from '../git/CreatePullRequestHost'
import { openThreadPullRequestAt } from '../git/openThreadPullRequest'
import { usePullRequestCreations } from '../git/pullRequestCreations'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { useHost } from './HostProvider'
import { useWorkspace } from './workspace'

/** Brings the question or approval the thread waits on into view, else the message box. */
/** Moves to the request, or the message box, of the pane `from` stands in: a chat may have a thread open beside it. */
function focusAnswer(from: Element) {
  const pane = from.closest('.main-chat') ?? document
  const request = pane.querySelector<HTMLElement>('[data-question-request]')
  if (request) {
    request.scrollIntoView({ block: 'nearest' })
    request.querySelector<HTMLElement>('button, input, textarea')?.focus()
    return
  }
  pane.querySelector<HTMLElement>('[data-composer-input]')?.focus()
}

/**
 * The header's one next action beside the lifecycle chip, which already names the step: **Answer**, **Reply**,
 * **Continue**, **Resume goal**, **Create pull request**, **Review changes**, **Open PR** or **Archive**.
 */
export function ThreadProgress({ task, readOnly }: { task: Task; readOnly: boolean }) {
  useLanguage()
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const creating = creationFor(usePullRequestCreations(), task.id)?.state === 'running'
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  const current = progressStep(lifecycle)
  if (!current) return null
  const next = readOnly
    ? null
    : nextAction(lifecycle, !!task.branch || !!task.lifecycle?.verified || !!task.pullRequest)
  // Changes has its own button beside this one.
  // The thread's own row says one is being created; offering it again would only answer the same.
  const action = next === 'review' || (next === 'create-pr' && creating) ? null : next
  const run = (label: string, work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  const act = (next: NextAction, from: Element) => {
    const label = t(NEXT_ACTION_LABELS[next])
    if (next === 'answer') return focusAnswer(from)
    if (next === 'resume' || next === 'resume-queue' || next === 'continue') {
      const state = ws.taskUi[task.id]
      const view =
        state?.views.find((entry) => entry.id === state.activeAgentViewId) ??
        state?.views.filter((entry) => entry.kind === 'agent').at(-1)
      // Without its chat open there is no session to resume here; the message box resumes it with a reply.
      if (view?.kind !== 'agent') return focusAnswer(from)
      return run(label, () =>
        next === 'resume-queue'
          ? invoke('agent.resumeQueue', view.sessionId)
          : invoke('agent.goal.control', view.sessionId, 'resume'),
      )
    }
    if (next === 'create-pr') {
      const repoId = pullRequestRepo(lifecycle)
      if (repoId) void openCreatePullRequest(task.id, repoId)
      return
    }
    if (next === 'open-pr') {
      const url = lifecycle.delivered?.url
      if (url) openThreadPullRequestAt(ws, task.id, url)
      return
    }
    run(label, async () => {
      await invoke('tasks.archive', task.id, true)
      ws.forgetTask(task.id)
      offerThreadUndo('archived', 1, () => invoke('tasks.archive', task.id, false))
    })
  }
  return (
    <span className="flex flex-none items-center gap-2 no-drag [-webkit-app-region:no-drag]">
      {action && (
        <Button
          size="xs"
          variant={action === 'archive' ? 'ghost' : 'secondary'}
          disabled={busy}
          onClick={(event) => act(action, event.currentTarget)}
        >
          {t(NEXT_ACTION_LABELS[action])}
        </Button>
      )}
    </span>
  )
}
