import { useEffect, useState } from 'react'
import type { BackgroundStatus, Computer } from '@ramu/shared/types'
import { restartAndWait, workingThreadTitles } from '@ramu/shared/hostRestart'
import { Dialog as ConfirmDialog } from '../Menu'
import { invoke, invokeUncachedOn } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { notify } from '@/components/app-toaster'
import { TOAST_MS } from '../chat/notificationCenter'
import { errorText } from '../lib/errors'
import { t, useLanguage } from '../i18n'

/** The titles of the threads whose agents are working on a host now, which a restart of its service stops. */
const workingThreadsOn = async (id: string) =>
  workingThreadTitles(await invokeUncachedOn(id, 'agent.all').catch(() => []), t('Untitled thread'))

/** Restarts another host's service; the host brings itself back, on the newest Ramu installed there. */
export const restartHostService = (id: string) =>
  restartAndWait(
    {
      status: () => invokeUncachedOn(id, 'background.status'),
      restart: () => invoke('computers.settings.invoke', id, 'background.restart', []),
    },
    t('The host has not answered since it restarted.'),
  )

/** The confirmation before restarting another host's service: it names what stops there and says threads resume. */
export function RestartServiceDialog({
  computer,
  onClose,
  onRestarted,
}: {
  computer: Computer
  onClose: () => void
  onRestarted?: (status: BackgroundStatus) => void
}) {
  useLanguage()
  const [working, setWorking] = useState<string[] | null>(null)
  useEffect(() => {
    let live = true
    void workingThreadsOn(computer.id).then((titles) => live && setWorking(titles))
    return () => {
      live = false
    }
  }, [computer.id])
  const confirm = () => {
    onClose()
    void restartHostService(computer.id).then(
      (status) => {
        notify.add({
          type: 'success',
          title: computer.name,
          description: status.version
            ? t('The service restarted on Ramu {0}.', { 0: status.version })
            : t('The service restarted.'),
          timeout: TOAST_MS.success,
        })
        onRestarted?.(status)
      },
      (reason: unknown) => notifyError(errorText(reason), t('Restart service')),
    )
  }
  return (
    <ConfirmDialog
      title={t('Restart the service on {0}?', { 0: computer.name })}
      confirmLabel={t('Restart service')}
      confirmDisabled={working === null}
      onCancel={onClose}
      onConfirm={confirm}
    >
      <p className="m-0 text-caption text-muted-foreground">
        {working?.length
          ? t('This stops the agents working in {0} there. Unfinished threads resume after the restart.', {
              0: working.join(', '),
            })
          : t('No agents are working there. Unfinished threads resume after the restart.')}
      </p>
      <p className="m-[6px_0_0] text-caption text-muted-foreground">
        {t('The service comes back on the newest Ramu installed on that host.')}
      </p>
    </ConfirmDialog>
  )
}
