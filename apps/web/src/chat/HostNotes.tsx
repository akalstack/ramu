import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, Ellipsis, Play } from '@/icons'
import { holdStatus, holdWaitText, roomAction, roomActionLabel, type RoomAction } from '@ramu/shared/chat/threadStatus'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { useHost } from '../workspace/HostProvider'
import { notifyError } from './Notifications'
import { Menu, type MenuEntry } from '../Menu'
import { offerThreadUndo } from '../sidebar/projects/threadUndo'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const LINE_CLASS =
  'mx-auto mb-2 flex w-full max-w-(--chat-column-width) items-center gap-2 px-4 text-control text-muted-foreground'

/**
 * **Start now** for a start waiting for room, or **Continue now** for a thread's next turn waiting for it: it goes ahead
 * at once, whatever the host's pressure. The host ignores it once the thread is already at work.
 */
export function StartNowButton({
  taskId,
  action = 'start',
  disabled,
}: {
  taskId: string
  action?: RoomAction
  disabled?: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const label = t(roomActionLabel(action))
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={disabled || busy}
      title={
        action === 'resume'
          ? t('Lets its commands go on now, even though this host is busy.')
          : t('Starts it now, even though this host is busy.')
      }
      onClick={() => {
        setBusy(true)
        void invoke('threads.startNow', taskId)
          .catch((error: unknown) => notifyError(errorText(error), label))
          .finally(() => setBusy(false))
      }}
    >
      <Play size={14} /> {label}
    </Button>
  )
}

/**
 * A thread waiting for room on its host, to start, for its next turn or to run its heavy commands: one line above the
 * message box with its place in line, Start now or Continue now, and a menu. A thread's own start or next turn can move
 * up the line, and a start can be cancelled (it is marked done, with Undo). Never while its agent waits on the person.
 */
export function HostNotes({ task, readOnly }: { task: Task | undefined; readOnly: boolean }) {
  useLanguage()
  const { id: hostId, invoke, status } = useHost()
  const action = roomAction(task)
  const held = !!action && (task?.hold?.kind === 'room' || task?.hold?.kind === 'command')
  const since = task?.hold?.kind === 'room' || task?.hold?.kind === 'command' ? task.hold.since : undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!held || since === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [held, since])
  // Idle agents hold memory between turns; stopping them is the one thing here that makes room sooner.
  const host = useQuery({
    queryKey: ['resources.host', hostId],
    queryFn: () => invoke('resources.host'),
    enabled: held && status === 'connected',
    refetchInterval: 60_000,
    retry: false,
  })
  if (!action || (task?.hold?.kind !== 'room' && task?.hold?.kind !== 'command')) return null
  const waiting = holdStatus(task.hold)
  const wait = holdWaitText(task.hold, t, now)
  const act = (label: string, call: () => Promise<unknown>) =>
    void call().catch((error: unknown) => notifyError(errorText(error), label))
  const commands = task.hold.kind === 'command'
  const idle = (host.data?.low?.idleThreads ?? []).filter((id) => id !== task.id)
  const ahead = task.hold.kind === 'room' && (task.hold.position ?? 1) > 1
  const moves: MenuEntry[] = [
    {
      key: 'up',
      label: t('Move up'),
      disabled: !ahead,
      onSelect: () => act(t('Move up'), () => invoke('threads.moveParked', task.id, 'up')),
    },
    {
      key: 'front',
      label: t('Move to front'),
      disabled: !ahead,
      onSelect: () => act(t('Move to front'), () => invoke('threads.moveParked', task.id, 'front')),
    },
  ]
  const items: MenuEntry[] = [
    // Heavy commands keep the order their agents started them in.
    ...(commands ? [] : moves),
    {
      key: 'settings',
      label: commands ? t('Heavy commands at once…') : t('Agents at once…'),
      title: commands ? t('Change how many heavy commands run at once') : t('Change how many agents run at once'),
      // How many may run at once is the one thing the person can change about why it waits.
      onSelect: () =>
        window.dispatchEvent(
          new CustomEvent('ramu:settings', {
            detail: {
              section: 'system',
              target: commands ? 'Heavy commands at once' : 'Agents running at once',
              host: hostId,
            },
          }),
        ),
    },
    ...(idle.length > 0
      ? ([
          {
            key: 'stop-idle',
            label: t('Stop {0} idle agents', { 0: idle.length }),
            title: t('Each starts again with its thread’s next message. Servers and terminals keep running.'),
            onSelect: () => act(t('Stop idle agents'), () => stopIdleThreads(anyHost, hostId, idle)),
          },
        ] satisfies MenuEntry[])
      : []),
    ...(action === 'start' && !commands
      ? ([
          { key: 'sep', separator: true },
          {
            key: 'cancel',
            label: t('Cancel start'),
            title: t('Marks it done; Undo puts it back in its place.'),
            onSelect: () =>
              act(t('Cancel start'), async () => {
                await invoke('tasks.done', task.id, true)
                offerThreadUndo('done', 1, () => invoke('tasks.done', task.id, false))
              }),
          },
        ] satisfies MenuEntry[])
      : []),
  ]
  return (
    <div className={LINE_CLASS} role="status">
      <Clock size={14} className="flex-none text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" title={`${wait.line} ${t(waiting.next!)}`}>
        {wait.line} <span className="text-muted-foreground">{t(waiting.next!)}</span>
      </span>
      {!readOnly && <StartNowButton taskId={task.id} action={action} />}
      <Menu
        label={t('Waiting options')}
        icon={<Ellipsis size={14} />}
        align="end"
        items={readOnly ? items.filter((item) => item.key === 'settings') : items}
      />
    </div>
  )
}
