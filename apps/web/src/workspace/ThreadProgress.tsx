import { useState } from 'react'
import { creationFor } from '@ramu/shared/pullRequestCreation'
import {
  NEXT_ACTION_LABELS,
  nextAction,
  progressStep,
  pullRequestRepo,
  threadLifecycle,
} from '@ramu/shared/chat/threadLifecycle'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { confirmArchive } from '../chat/ThreadRoutinesDialog'
import { openCreatePullRequest } from '../git/CreatePullRequestHost'
import { openThreadPullRequestAt } from '../git/openThreadPullRequest'
import { usePullRequestCreations } from '../git/pullRequestCreations'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'
import { useHost } from './HostProvider'
import { openSourceControl } from './panelOpen'
import { useWorkspace } from './workspace'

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

/** A thread's one next step, null while there is none, and how to take it. `from` is the control that was pressed. */
export function useNextStep(task: Task, readOnly: boolean) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const creating = creationFor(usePullRequestCreations(), task.id)?.state === 'running'
  const lifecycle = threadLifecycle(task, task.goalState, task.lifecycle)
  const next =
    readOnly || !progressStep(lifecycle)
      ? null
      : nextAction(lifecycle, !!task.branch || !!task.lifecycle?.verified || !!task.pullRequest)
  const run = (label: string, work: () => Promise<unknown>) => {
    setBusy(true)
    void work()
      .catch((error: unknown) => notifyError(errorText(error), label))
      .finally(() => setBusy(false))
  }
  const act = (from: Element) => {
    if (!next) return
    const label = t(NEXT_ACTION_LABELS[next])
    if (next === 'answer') return focusAnswer(from)
    if (next === 'review') return openSourceControl(ws, task.id)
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
      const thread = { call: invoke, taskId: task.id }
      const archiving = await confirmArchive([thread])
      if (!archiving) return
      await archiving.archive(thread)
      ws.forgetTask(task.id)
      offerThreadUndo('archived', 1, () => archiving.undo(thread))
    })
  }
  // The thread's own row says one is being created; offering it again would only answer the same.
  return { next: next === 'create-pr' && creating ? null : next, busy, act }
}

/**
 * The header's one next action beside the lifecycle chip, which already names the step: **Answer**, **Reply**,
 * **Continue**, **Resume goal**, **Create pull request**, **Open PR** or **Archive**. Changes has its own button beside
 * this one.
 */
export function ThreadProgress({ task, readOnly }: { task: Task; readOnly: boolean }) {
  useLanguage()
  const { next, busy, act } = useNextStep(task, readOnly)
  if (!progressStep(threadLifecycle(task, task.goalState, task.lifecycle))) return null
  return (
    <span className="flex flex-none items-center gap-2 no-drag [-webkit-app-region:no-drag]">
      {next && next !== 'review' && (
        <Button
          size="xs"
          variant={next === 'archive' ? 'ghost' : 'secondary'}
          disabled={busy}
          onClick={(event) => act(event.currentTarget)}
        >
          {t(NEXT_ACTION_LABELS[next])}
        </Button>
      )}
    </span>
  )
}
