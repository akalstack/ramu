import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, MemoryStick, Play } from '@/icons'
import { holdStatus } from '@ramu/shared/chat/threadStatus'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { notifyError } from './Notifications'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const LINE_CLASS = 'mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-center gap-2 px-1 text-control text-soft'

/** **Start now** for a start waiting for room: it goes ahead at once, whatever the host's pressure. */
export function StartNowButton({ taskId, disabled }: { taskId: string; disabled?: boolean }) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={disabled || busy}
      title={t('Starts it now, even though this host is busy.')}
      onClick={() => {
        setBusy(true)
        void invoke('threads.startNow', taskId)
          .catch((error: unknown) => notifyError(errorText(error), t('Start now')))
          .finally(() => setBusy(false))
      }}
    >
      <Play size={14} /> {t('Start now')}
    </Button>
  )
}

/**
 * One line above the message box about the host this thread runs on: that it waits for room to start, with Start now,
 * or, while the person's own turn runs on a host under pressure, that the host is low on memory or busy, with the
 * Resources action that stops idle agents.
 */
export function HostNotes({
  task,
  working,
  readOnly,
}: {
  task: Task | undefined
  working: boolean
  readOnly: boolean
}) {
  useLanguage()
  const { id: hostId, invoke, status } = useHost()
  const host = useQuery({
    queryKey: ['resources.host', hostId],
    queryFn: () => invoke('resources.host'),
    enabled: working && status === 'connected',
    refetchInterval: 60_000,
    retry: false,
  })
  const [stopping, setStopping] = useState(false)
  if (!task) return null
  if (task.hold?.kind === 'room') {
    const waiting = holdStatus(task.hold)
    return (
      <div className={LINE_CLASS} role="status">
        <Clock size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">
          {t(waiting.full)} <span className="text-muted-foreground">{t(waiting.next!)}</span>
        </span>
        {!readOnly && <StartNowButton taskId={task.id} />}
      </div>
    )
  }
  const pressure = working ? host.data?.pressure : null
  if (!pressure) return null
  const mac = host.data?.platform === 'darwin'
  const idle = (host.data?.low?.idleThreads ?? []).filter((id) => id !== task.id)
  return (
    <div className={LINE_CLASS} role="status">
      <MemoryStick size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">
        {pressure.memory
          ? t(mac ? 'This Mac is low on memory' : 'This computer is low on memory')
          : t(mac ? 'This Mac is busy' : 'This computer is busy')}
      </span>
      {!readOnly && idle.length > 0 && (
        <Button
          size="sm"
          variant="ghost"
          disabled={stopping}
          title={t('Each starts again with its thread’s next message. Servers and terminals keep running.')}
          onClick={() => {
            setStopping(true)
            void stopIdleThreads(anyHost, hostId, idle)
              .then(
                () => host.refetch(),
                (error: unknown) => notifyError(errorText(error)),
              )
              .finally(() => setStopping(false))
          }}
        >
          {stopping ? t('Stopping…') : t('Stop {0} idle agents', { 0: idle.length })}
        </Button>
      )}
    </div>
  )
}
