import { useState } from 'react'
import type { NetworkStatus } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t } from '../../i18n'

/**
 * Why this host is not listening, and what to do about it. When another program holds the port it is named: a Ramu
 * service by its kind, version, process and path, so a forgotten development copy or an older version is recognised.
 */
export function listenErrorText(status: Pick<NetworkStatus, 'host' | 'port' | 'error' | 'errorHolder'>): string {
  const holder = status.error === 'EADDRINUSE' ? status.errorHolder : null
  if (!holder) {
    const retrying = t('Cannot listen on {0}:{1} ({2}). Local use still works, and Ramu keeps retrying.', {
      0: status.host,
      1: status.port,
      2: status.error ?? '',
    })
    return status.error === 'EADDRINUSE'
      ? `${retrying} ${t('Another app may be using this port; you can choose another port in Reachable from.')}`
      : retrying
  }
  if (!holder.ramu)
    return t('Port {0} is used by {1} (process {2}). Quit it, or choose another port in Reachable from.', {
      0: status.port,
      1: holder.name || t('another app'),
      2: holder.pid,
    })
  const values = { 0: status.port, 1: holder.ramu.version, 2: holder.pid, 3: holder.ramu.path }
  const held = holder.ramu.development
    ? t('Port {0} is held by a development copy of Ramu ({1}, process {2}) at {3}.', values)
    : holder.ramu.olderVersion
      ? t('Port {0} is held by an older version of Ramu ({1}, process {2}) at {3}.', values)
      : t('Port {0} is held by another Ramu ({1}, process {2}) at {3}.', values)
  return holder.stoppable
    ? `${held} ${t('Stop it so this Ramu can listen.')}`
    : `${held} ${t('Quit it, or choose another port in Reachable from.')}`
}

/** The listener's error, with Stop it when the holder is a Ramu service this host may stop. */
export function ListenError({
  status,
  stop,
  onStatus,
  onError,
}: {
  status: NetworkStatus
  stop: (pid: number) => Promise<NetworkStatus>
  onStatus: (status: NetworkStatus) => void
  onError: (error: unknown) => void
}) {
  const [stopping, setStopping] = useState(false)
  const holder = status.error === 'EADDRINUSE' ? status.errorHolder : null
  return (
    <>
      {listenErrorText(status)}
      {holder?.ramu && holder.stoppable && (
        <Button
          variant="secondary"
          size="sm"
          disabled={stopping}
          onClick={() => {
            setStopping(true)
            void stop(holder.pid)
              .then(onStatus, onError)
              .finally(() => setStopping(false))
          }}
        >
          {t('Stop it')}
        </Button>
      )}
    </>
  )
}
