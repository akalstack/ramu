import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, Ellipsis, Play } from '@/icons'
import {
  cpuBreakdown,
  cpuPercent,
  heaviestThreads,
  memorySize,
  resourceThreadName,
  type HostResources,
  type ThreadResources,
} from '@ramu/shared/resources'
import { holdStatus, roomAction } from '@ramu/shared/chat/threadStatus'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { t, useLanguage } from '../i18n'
import { invokeOn } from '../ipc'
import { errorText } from '../lib/errors'
import { useHostOverviews } from '../workspace/hostOverview'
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
  action?: 'start' | 'continue'
  disabled?: boolean
}) {
  useLanguage()
  const { invoke } = useHost()
  const [busy, setBusy] = useState(false)
  const label = action === 'continue' ? t('Continue now') : t('Start now')
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={disabled || busy}
      title={t('Starts it now, even though this host is busy.')}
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
  const { id: hostId, invoke } = useHost()
  const action = roomAction(task)
  if (!action || (task?.hold?.kind !== 'room' && task?.hold?.kind !== 'command')) return null
  const waiting = holdStatus(task.hold)
  const act = (label: string, call: () => Promise<unknown>) =>
    void call().catch((error: unknown) => notifyError(errorText(error), label))
  const commands = task.hold.kind === 'command'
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
      <span className="min-w-0 flex-1 truncate" title={`${t(waiting.full, waiting.values)} ${t(waiting.next!)}`}>
        {t(waiting.full, waiting.values)} <span className="text-muted-foreground">{t(waiting.next!)}</span>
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

/**
 * While the person's own turn runs on a host under pressure, a quiet chip in the message box's toolbar: the host is
 * busy or low on memory. Its card says why (load against cores, or memory left), which of Ramu's threads weigh most,
 * what that means for the work, and offers to stop idle agents. The host decides pressure over several checks, so a
 * single spike never shows it and it does not flicker away and back.
 */
export function HostPressureChip({
  taskId,
  working,
  readOnly,
}: {
  taskId: string
  working: boolean
  readOnly: boolean
}) {
  useLanguage()
  const { id: hostId, invoke, status } = useHost()
  const [open, setOpen] = useState(false)
  const host = useQuery({
    queryKey: ['resources.host', hostId],
    queryFn: () => invoke('resources.host'),
    enabled: working && status === 'connected',
    refetchInterval: 60_000,
    retry: false,
  })
  const pressure = working ? host.data?.pressure : null
  if (!pressure) return null
  const mac = host.data?.platform === 'darwin'
  const memory = pressure.memory
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        openOnHover
        delay={250}
        render={
          <Button
            variant="ghost"
            size="xs"
            type="button"
            className="host-pressure-chip h-7 min-h-7 flex-none gap-1.5 rounded-full border-0 bg-transparent px-2 text-caption font-normal text-muted-foreground shadow-none hover:bg-hover hover:text-foreground aria-expanded:bg-hover aria-expanded:text-foreground"
          />
        }
      >
        <span className="size-1.5 flex-none rounded-full bg-need" aria-hidden="true" />
        {memory ? t('Low memory') : t(mac ? 'Mac busy' : 'Computer busy')}
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        className="w-[300px] max-w-[calc(100vw-24px)] gap-2 rounded-(--radius-m) border border-edge bg-card p-3 text-control text-foreground shadow-(--shadow-float) ring-0"
      >
        {open && (
          <HostPressureDetails
            hostId={hostId}
            taskId={taskId}
            mac={mac}
            memory={memory}
            host={host.data!}
            readOnly={readOnly}
            onStopped={() => void host.refetch()}
          />
        )}
      </PopoverContent>
    </Popover>
  )
}

function HostPressureDetails({
  hostId,
  taskId,
  mac,
  memory,
  host,
  readOnly,
  onStopped,
}: {
  hostId: string
  taskId: string
  mac: boolean
  memory: boolean
  host: HostResources
  readOnly: boolean
  onStopped: () => void
}) {
  const { invoke } = useHost()
  const [stopping, setStopping] = useState(false)
  // Read only while the card is open: it runs `ps` on the host.
  const snapshot = useQuery({
    queryKey: ['resources', hostId],
    queryFn: () => invoke('resources.snapshot'),
    refetchInterval: 5000,
    retry: false,
  })
  const overview = useHostOverviews([hostId])[0]?.data
  const idle = (host.low?.idleThreads ?? []).filter((id) => id !== taskId)
  const threads = snapshot.data ? heaviestThreads(snapshot.data.threads, memory ? 'memory' : 'cpu') : []
  const cores = snapshot.data?.cores ?? host.load?.cores ?? 1
  const other = snapshot.data
    ? memory
      ? null
      : cpuBreakdown(
          snapshot.data.threads.reduce((sum, thread) => sum + thread.cpu, 0),
          snapshot.data.ramuCpu ?? 0,
          snapshot.data.hostCpu,
          cores,
        ).other
    : null
  const title = (thread: ThreadResources) => {
    const name = resourceThreadName(overview?.tasks.find((task) => task.id === thread.taskId)?.title, thread)
    return name.copy ? t(name.text) : name.text
  }
  return (
    <>
      <p className="m-0 font-semibold">
        {memory
          ? t(mac ? 'This Mac is low on memory' : 'This computer is low on memory')
          : t(mac ? 'This Mac is busy' : 'This computer is busy')}
      </p>
      <p className="m-0 text-caption text-muted-foreground">
        {memory
          ? host.memory
            ? t('{0} free of {1}.', {
                0: memorySize(host.memory.availableBytes),
                1: memorySize(host.memory.totalBytes),
              })
            : null
          : host.load
            ? t('CPU load {0} on {1} cores, across every app on it.', { 0: host.load.average, 1: host.load.cores })
            : t('Its processors have been near full for a few minutes, across every app on it.')}{' '}
        {t('Threads may run slower, and turns nobody started just now wait for room.')}
      </p>
      {(threads.length > 0 || (other ?? 0) >= 1) && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption" aria-label={t('Using the most')}>
          {threads.map((thread) => (
            <li key={thread.taskId} className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{title(thread)}</span>
              <span className="flex-none tabular-nums text-muted-foreground">
                {memory ? memorySize(thread.rssBytes) : cpuPercent(thread.cpu, cores)}
              </span>
            </li>
          ))}
          {other !== null && other >= 1 && (
            <li className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{t('Other apps')}</span>
              <span className="flex-none tabular-nums text-muted-foreground">{cpuPercent(other, cores)}</span>
            </li>
          )}
        </ul>
      )}
      {!readOnly && idle.length > 0 && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          disabled={stopping}
          title={t('Each starts again with its thread’s next message. Servers and terminals keep running.')}
          onClick={() => {
            setStopping(true)
            void stopIdleThreads(anyHost, hostId, idle)
              .then(onStopped, (error: unknown) => notifyError(errorText(error)))
              .finally(() => setStopping(false))
          }}
        >
          {stopping ? t('Stopping…') : t('Stop {0} idle agents', { 0: idle.length })}
        </Button>
      )}
    </>
  )
}
