import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  REASON_STEP_LABELS,
  reasonDestination,
  reasonLine,
  reasonStep,
  type NeedsYouReason,
} from '@ramu/shared/needsYouReasons'
import { routineReminder } from '@ramu/shared/reminders'
import { Button } from '@/components/desktop-button'
import { StatusGlyph } from '@/components/status-glyph'
import { ChevronDown } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { continueGoal, openReview, resolveConflicts, retryFailed } from './reasonSteps'
import { finishReminder, snoozeChoices, snoozeReminder } from './reminderActions'
import { StateLine, StateText } from './StateLine'

/**
 * Why the thread needs the person, in the words of its Needs you row, with that reason's one step. A failure and a
 * request stay said for as long as they are true, so neither can be closed.
 */
export function NeedsYouLine({
  hostId,
  taskId,
  reason,
  readOnly,
  onContinue,
}: {
  hostId: string
  taskId: string
  reason: NeedsYouReason
  readOnly: boolean
  /** The thread is about to go on: the conversation follows its end again, on the model the person picked. */
  onContinue: () => unknown
}) {
  useLanguage()
  const { select } = useHostSelection()
  const ws = useWorkspace()
  const queries = useQueryClient()
  const [busy, setBusy] = useState(false)
  const run = (work: () => Promise<unknown>, reread?: 'threads.held' | 'notices.list') => {
    setBusy(true)
    void work()
      .then(() => reread && queries.invalidateQueries({ queryKey: ipcQueryKeyOn(hostId, reread) }))
      .catch((error: unknown) => notifyError(errorText(error)))
      .finally(() => setBusy(false))
  }
  const step = reasonStep(reason)
  const take = () => {
    switch (reason.kind) {
      case 'request':
        return select(hostId, reasonDestination(taskId, reason))
      case 'turn-limit': {
        const { sessionId } = reason
        if (!sessionId) return
        onContinue()
        return run(() => continueGoal(hostId, sessionId))
      }
      case 'failure':
        return run(async () => {
          await onContinue()
          await retryFailed(hostId, taskId)
        })
      case 'pull-request':
        if (step === 'resolve-conflicts') return run(() => resolveConflicts(hostId, taskId, reason.pullRequest))
        return step === 'open-pull-request'
          ? select(hostId, reasonDestination(taskId, reason))
          : openReview(ws, reason.pullRequest)
      case 'held':
        return run(
          () => invokeOn(hostId, step === 'push' ? 'threads.pushHeld' : 'threads.keep', taskId),
          'threads.held',
        )
      case 'reminder': {
        const { notice } = reason
        if (routineReminder(notice)) run(() => finishReminder(hostId, notice), 'notices.list')
      }
    }
  }
  const text = reasonLine(reason, t)
  const reminder = reason.kind === 'reminder' && routineReminder(reason.notice) ? reason.notice : null
  return (
    <StateLine
      icon={<StatusGlyph status={reason.kind === 'failure' ? 'failed' : 'needs-you'} size={14} label={null} />}
      title={text}
      tooltip={text}
      details={reason.kind === 'failure' && reason.error ? <StateText>{reason.error}</StateText> : undefined}
      actions={
        !readOnly &&
        (step || reminder) && (
          <>
            {step && (
              <Button size="xs" className="flex-none" disabled={busy} onClick={take}>
                {t(REASON_STEP_LABELS[step])}
              </Button>
            )}
            {reminder && (
              <Menu
                label={t('Snooze')}
                align="end"
                disabled={busy}
                className="flex h-6 flex-none items-center gap-1 rounded-(--radius-s) px-2 text-caption text-muted-foreground hover:bg-hover hover:text-foreground"
                icon={
                  <>
                    {t('Snooze')}
                    <ChevronDown size={12} aria-hidden />
                  </>
                }
                items={snoozeChoices().map(({ choice, label }) => ({
                  key: choice,
                  label,
                  onSelect: () => run(() => snoozeReminder(hostId, reminder, choice), 'notices.list'),
                }))}
              />
            )}
          </>
        )
      }
      data-needs-you-line=""
    />
  )
}
