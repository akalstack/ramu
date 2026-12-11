import { useState } from 'react'
import { followUpChecklists, type FollowUpStep } from '@ramu/shared/chat/followUps'
import type { ChatFollowUp, FiredFollowUp } from '@ramu/shared/types'
import { Circle, CircleCheck, Hourglass, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayRow } from '../composer/ComposerTraySection'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/**
 * What a chat that started threads does once they report: its follow-ups as checklists. Follow-ups waiting on the
 * same threads are one list of steps in the order the agent left them, each by its short label; a step is ticked once
 * it fired, and the person can cancel one still waiting. A quiet chip in the tray, counting the steps still to come.
 */
export function FollowUpsSection({
  followUps,
  done,
  readOnly,
}: {
  followUps: ChatFollowUp[]
  done: FiredFollowUp[]
  readOnly: boolean
}) {
  useLanguage()
  const ws = useWorkspace()
  const title = t('Follow-ups')
  const lists = followUpChecklists(followUps, done)
  const titleOf = (id: string) => ws.tasks.find((task) => task.id === id)?.title || t('a thread')
  return (
    <ComposerTraySection aria-label={title} title={title} count={followUps.length} icon={<Hourglass />}>
      <div className="flex max-h-60 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-contain">
        {lists.map((list) => (
          <section key={list.key} className="flex flex-col gap-0.5">
            <h4 className="m-0 truncate px-1.5 text-caption font-normal text-(--text-3)">
              {list.waitingFor.length
                ? `${t('Waiting for {0}', { '0': list.waitingFor.map(titleOf).join(', ') })}${
                    list.waitingFor.length < list.threadIds.length
                      ? ` · ${t('{0} of {1} reported', {
                          '0': list.threadIds.length - list.waitingFor.length,
                          '1': list.threadIds.length,
                        })}`
                      : ''
                  }`
                : t('Every thread reported')}
            </h4>
            <ol className={TRAY_LIST_CLASS}>
              {list.steps.map((step) => (
                <StepRow key={step.id} step={step} readOnly={readOnly} />
              ))}
            </ol>
          </section>
        ))}
      </div>
    </ComposerTraySection>
  )
}

function StepRow({ step, readOnly }: { step: FollowUpStep; readOnly: boolean }) {
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  return (
    <TrayRow
      lead={step.done ? <CircleCheck size={14} className="text-(--good)" /> : <Circle size={14} />}
      title={step.label}
      tooltip={step.note ?? step.label}
      detail={step.done ? t('Done') : undefined}
      actions={
        !readOnly &&
        !step.done && (
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={busy}
            aria-label={t('Cancel follow-up')}
            title={t('Cancel follow-up')}
            onClick={() => {
              setBusy(true)
              void invoke('threads.cancelFollowUp', step.id)
                .catch((error: unknown) => notifyError(errorText(error), t('Cancel follow-up')))
                .finally(() => setBusy(false))
            }}
          >
            <X size={12} />
          </Button>
        )
      }
    />
  )
}
