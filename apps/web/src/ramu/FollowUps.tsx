import { useState } from 'react'
import type { ChatFollowUp } from '@ramu/shared/types'
import { Hourglass, X } from '@/icons'
import { Button } from '@/components/desktop-button'
import { notifyError } from '../chat/Notifications'
import { ComposerTraySection, TRAY_LIST_CLASS, TrayRow } from '../composer/ComposerTraySection'
import { t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'

/**
 * What a thread that started threads waits on: notes it gets back once the threads
 * it named have all sent their final report. A quiet chip in the tray; the person reads each note and the threads it
 * waits for, and can cancel it.
 */
export function FollowUpsSection({ followUps, readOnly }: { followUps: ChatFollowUp[]; readOnly: boolean }) {
  useLanguage()
  const title = t('Follow-ups')
  return (
    <ComposerTraySection aria-label={title} title={title} count={followUps.length} icon={<Hourglass />}>
      <ul className={TRAY_LIST_CLASS}>
        {followUps.map((followUp) => (
          <FollowUpRow key={followUp.id} followUp={followUp} readOnly={readOnly} />
        ))}
      </ul>
    </ComposerTraySection>
  )
}

function FollowUpRow({ followUp, readOnly }: { followUp: ChatFollowUp; readOnly: boolean }) {
  const ws = useWorkspace()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const waiting = followUp.threadIds.filter((id) => !followUp.reported.includes(id))
  const titles = waiting.map((id) => ws.tasks.find((task) => task.id === id)?.title || t('a thread'))
  return (
    <TrayRow
      lead={<Hourglass size={14} />}
      title={followUp.note}
      tooltip={`${followUp.note}\n${t('Waiting for {0}', { '0': titles.join(', ') })}`}
      detail={
        <>
          {t('Waiting for {0}', { '0': titles.join(', ') })}
          {followUp.reported.length > 0 &&
            ` · ${t('{0} of {1} reported', { '0': followUp.reported.length, '1': followUp.threadIds.length })}`}
        </>
      }
      actions={
        !readOnly && (
          <Button
            variant="ghost"
            size="icon-xs"
            disabled={busy}
            aria-label={t('Cancel follow-up')}
            title={t('Cancel follow-up')}
            onClick={() => {
              setBusy(true)
              void invoke('threads.cancelFollowUp', followUp.id)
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
