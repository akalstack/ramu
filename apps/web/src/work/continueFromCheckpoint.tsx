import { hostAway } from '@ramu/shared/chat/waitingSend'
import { useState } from 'react'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { continuable, type CheckpointCopy } from '@ramu/shared/continuation'
import type { Computer } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { formatLocale, t, useLanguage } from '../i18n'
import { errorText } from '../lib/errors'
import { shareRead } from '../lib/shareValues'
import { ipcQueryKeyOn } from '../dataQueries'
import { queryInvokerFor } from '../git/hostQuery'
import { invokeOn } from '../ipc'
import { notifyError } from '../chat/Notifications'
import { useViewOnly } from '../composer/useViewOnly'
import { useComputers } from '../workspace/computers'
import { useHostSelection } from '../workspace/HostSelection'

/**
 * Threads whose host is offline that a reachable host can continue from their last checkpoint, read from every
 * connected host. `stuck` keeps only those that were working when their host went away.
 */
export function useContinuable(options: { taskId?: string; stuck?: boolean } = {}) {
  const computers = useComputers()?.computers ?? []
  const hosts = computers.filter((computer) => computer.status === 'connected').map((computer) => computer.id)
  const lists = useQueries({
    queries: hosts.map((host) => ({
      queryKey: ipcQueryKeyOn(host, 'threads.checkpoints'),
      queryFn: () => queryInvokerFor(host)('threads.checkpoints'),
      refetchInterval: 60_000,
      structuralSharing: shareRead,
    })),
  })
  const held = hosts.map((host, index) => ({ host, copies: lists[index]?.data ?? [] }))
  // A host this device has not paired with may be up; only one it can see is offline is called that.
  const offline = (hostId: string) =>
    computers.some((computer) => computer.hostId === hostId && hostAway(computer.status))
  return { entries: continuable(held, offline, options), computers }
}

const clock = (at: number) =>
  new Date(at).toLocaleString(formatLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** What continuing loses: everything the offline host did after its last checkpoint. */
export function lostText(copy: CheckpointCopy) {
  return t('Continues from the checkpoint at {0}; work on {1} after it is lost.', {
    0: clock(copy.checkpointAt),
    1: copy.hostName,
  })
}

/** **Continue on ‹host›** for each host that can, opening the new thread there once it starts. */
export function ContinueButtons({
  copy,
  hosts,
  computers,
}: {
  copy: CheckpointCopy
  hosts: string[]
  computers: Computer[]
}) {
  useLanguage()
  const queries = useQueryClient()
  const { select } = useHostSelection()
  const viewOnly = useViewOnly()
  const [busy, setBusy] = useState(false)
  const start = async (host: string) => {
    setBusy(true)
    try {
      const started = await invokeOn(host, 'threads.continueFromCheckpoint', copy.taskId)
      await queries.invalidateQueries({ queryKey: ipcQueryKeyOn(host, 'threads.checkpoints') })
      select(host, { kind: 'task', taskId: started.taskId })
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {hosts.map((host) => (
        <Button key={host} size="xs" variant="secondary" disabled={busy || viewOnly} onClick={() => void start(host)}>
          {t('Continue on {0}', { 0: computers.find((computer) => computer.id === host)?.name ?? host })}
        </Button>
      ))}
    </>
  )
}
