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
import { ChevronDown, X } from '@/icons'
import { notifyError } from '../chat/Notifications'
import { ipcQueryKeyOn } from '../dataQueries'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { Menu } from '../Menu'
import { useHostSelection } from '../workspace/HostSelection'
import { useWorkspace } from '../workspace/workspace'
import { dropFailureLine } from './failureSeen'
import { continueGoal, openReview, retryFailed } from './reasonSteps'
import { finishReminder, snoozeChoices, snoozeReminder } from './reminderActions'

/**
 * Above the message box, why the thread needs the person: its most urgent reason in the words of its Needs you row, with
 * that reason's one step. `reasons` are those no card on screen already says. A failure's line can be closed, since
 * nothing else takes it away while its thread stays open.
 */
export function NeedsYouLine({
  hostId,
  taskId,
  reasons,
  readOnly,
  onContinue,
}: {
  hostId: string
  taskId: string
  reasons: readonly NeedsYouReason[]
  readOnly: boolean
  /** The thread is about to go on, so the conversation follows its end again. */
  onContinue: () => void
}) {
  useLanguage()
  const { select } = useHostSelection()
  const ws = useWorkspace()
  const queries = useQueryClient()
  const [busy, setBusy] = useState(false)
  const reason = reasons[0]
  if (!reason) return null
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
        onContinue()
        return run(() => retryFailed(hostId, taskId).then(() => dropFailureLine(hostId, taskId)))
      case 'pull-request':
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
  const others = reasons.slice(1)
  const reminder = reason.kind === 'reminder' && routineReminder(reason.notice) ? reason.notice : null
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2 px-1 text-caption" role="status" data-needs-you-line="">
      <StatusGlyph status={reason.kind === 'failure' ? 'failed' : 'needs-you'} size={14} label={null} />
      <span className="min-w-0 flex-1 truncate text-foreground" title={text}>
        {text}
      </span>
      {others.length > 0 && (
        <span
          className="flex-none text-muted-foreground tabular-nums"
          title={others.map((other) => reasonLine(other, t)).join('\n')}
        >
          {t('+{0} more', { 0: others.length })}
        </span>
      )}
      {!readOnly && step && (
        <Button size="xs" className="flex-none" disabled={busy} onClick={take}>
          {t(REASON_STEP_LABELS[step])}
        </Button>
      )}
      {!readOnly && reminder && (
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
      {reason.kind === 'failure' && (
        <Button
          variant="ghost"
          size="icon-xs"
          className="flex-none"
          aria-label={t('Close')}
          onClick={() => dropFailureLine(hostId, taskId)}
        >
          <X size={13} />
        </Button>
      )}
    </div>
  )
}
