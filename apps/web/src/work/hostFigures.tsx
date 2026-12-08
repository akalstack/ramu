import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { idleAgents, type ResourceSnapshot } from '@ramu/shared/resources'
import type { StorageSnapshot } from '@ramu/shared/storage'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { resourcesQuery } from '../chat/ResourcesStatus'
import { useComputers } from '../workspace/computers'
import { errorText } from '../lib/errors'
import { notifyError } from '../chat/Notifications'
import { storageQuery } from '../chat/StorageSection'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>

/** Work reads its hosts' figures less often than the open Resources panel, since the page can stay open all day. */
const POLL_MS = 15_000

/** One host's figures for Work: what its agents, memory and disk hold, once read. */
export interface HostFigures {
  id: string
  resources?: ResourceSnapshot
  storage?: StorageSnapshot
  refetch: () => void
}

/**
 * Every connected host's resources and disk, shared with Resources by their query keys. Read only while `shown`, so a
 * hidden Work page runs no `ps` on its hosts.
 */
export function useHostFigures(shown: boolean): HostFigures[] {
  const ids = (useComputers()?.computers ?? [])
    .filter((computer) => computer.status === 'connected')
    .map((computer) => computer.id)
  const resources = useQueries({
    queries: ids.map((id) => ({ ...resourcesQuery(id), enabled: shown, refetchInterval: POLL_MS })),
  })
  const storage = useQueries({ queries: ids.map((id) => ({ ...storageQuery(id), enabled: shown })) })
  return ids.map((id, index) => ({
    id,
    resources: resources[index]?.data,
    storage: storage[index]?.data,
    refetch: () => void resources[index]?.refetch(),
  }))
}

/**
 * Stops the agents of every thread on every host that has no turn in progress, which hold memory between turns; each
 * starts again with its thread's next message. Nothing shows while no agent is idle.
 */
export function StopIdleAgents({ figures }: { figures: HostFigures[] }) {
  useLanguage()
  const [stopping, setStopping] = useState(false)
  const idle = figures.flatMap((host) => {
    const { taskIds } = idleAgents(host.resources?.threads ?? [])
    return taskIds.length ? [{ host, taskIds }] : []
  })
  if (!idle.length) return null
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={stopping}
      title={t('Each starts again with its thread’s next message. Servers and terminals keep running.')}
      onClick={() => {
        setStopping(true)
        void Promise.all(
          idle.map(({ host, taskIds }) => stopIdleThreads(invokeOn as unknown as Invoke, host.id, taskIds)),
        )
          .then(() => idle.forEach(({ host }) => host.refetch()))
          .catch((error: unknown) => notifyError(errorText(error)))
          .finally(() => setStopping(false))
      }}
    >
      {stopping ? t('Stopping…') : t('Stop idle agents')}
    </Button>
  )
}
