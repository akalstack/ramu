import { useEffect, useState, useSyncExternalStore } from 'react'
import { useQueries } from '@tanstack/react-query'
import { ChevronDown, MemoryStick, Square, X } from '@/icons'
import {
  cpuBreakdown,
  cpuPercent,
  idleAgents,
  isBusy,
  isLowMemory,
  memoryBreakdown,
  memorySize,
  ramuTotalUsage,
  resourceThreadName,
  stopItemCall,
  stopThreadResources,
  threadActivity,
  threadServerGroups,
  type HostMemory,
  type HostRoom,
  type ResourceItem,
  type ThreadResources,
} from '@ramu/shared/resources'
import type { ThreadServer } from '@ramu/shared/servers'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { RowButton } from '@/components/row-button'
import { Popover, PopoverContent, PopoverHeader, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { notifyError } from './Notifications'
import { useStatusPanel } from './notificationCenter'
import { t, useLanguage } from '../i18n'
import { invokeOn, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { useHost } from '../workspace/HostProvider'
import { ServerRow, useOpenServer } from './ThreadServers'
import { StorageSection } from './StorageSection'
import { cn } from 'cn'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { Pill, type Tone } from '@/components/tone'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const POLL_MS = 5000

/** A request to show Resources on one host, from Needs you's low-disk row; counted so the same host can be asked again. */
let request: { hostId: string; count: number } = { hostId: '', count: 0 }
const requestListeners = new Set<() => void>()
const subscribeRequests = (listener: () => void) => {
  requestListeners.add(listener)
  return () => requestListeners.delete(listener)
}

/** Opens Resources on that host's tab, scrolled to Storage. */
export function openResources(hostId: string) {
  request = { hostId, count: request.count + 1 }
  for (const listener of requestListeners) listener()
}

const useResourcesRequest = () => useSyncExternalStore(subscribeRequests, () => request)

/** One host's resource figures, under the key every reader of them shares, so two views never read `ps` twice. */
export const resourcesQuery = (hostId: string) => ({
  queryKey: ['resources', hostId],
  queryFn: () => invokeOn(hostId, 'resources.snapshot'),
  retry: false,
})

/**
 * Figures for every connected owner host, read only while this hook is mounted, so a closed panel runs no `ps`. The
 * browsing filter only puts its host first: what a machine holds matters whichever host's threads are being browsed.
 */
function useResources() {
  const computers = useComputers()
  const scope = computers?.scope
  const ids = (computers?.computers ?? [])
    .filter((computer) => computer.status === 'connected')
    .map((computer) => computer.id)
    .sort((a, b) => Number(b === scope) - Number(a === scope))
  const queries = useQueries({
    queries: ids.map((id) => ({ ...resourcesQuery(id), refetchInterval: POLL_MS })),
  })
  const servers = useQueries({
    queries: ids.map((id) => ({
      queryKey: ['servers', id, undefined],
      queryFn: () => invokeOn(id, 'servers.list'),
      refetchInterval: POLL_MS,
      retry: false,
    })),
  })
  const appUsage = useQueries({
    queries: [
      {
        queryKey: ['resources', 'app'],
        queryFn: async () => {
          try {
            return await ramu.invoke('computers.appUsage')
          } catch {
            const rssBytes = await ramu.invoke('computers.appMemory').catch(() => 0)
            return { rssBytes: typeof rssBytes === 'number' ? rssBytes : 0, cpu: 0 }
          }
        },
        refetchInterval: POLL_MS,
        retry: false,
      },
    ],
  })[0]?.data
  return {
    current: computers?.current,
    appUsage: appUsage ?? { rssBytes: 0, cpu: 0 },
    snapshots: ids.flatMap((id, index) => {
      const data = queries[index]?.data
      return data
        ? [
            {
              id,
              data,
              servers: servers[index]?.data ?? [],
              refetch: () => {
                void queries[index]!.refetch()
                void servers[index]?.refetch()
              },
            },
          ]
        : []
    }),
  }
}

const percent = (part: number, whole: number) => `${whole > 0 ? Math.min(100, (part / whole) * 100) : 0}%`

/** One part of a stacked bar, with its legend entry. */
interface Part {
  key: string
  label: string
  value: number
  text: string
  className: string
}

/**
 * One reading of the host: the headline figure, a bar with a hairline between its parts (Ramu's threads in the accent,
 * Ramu itself lighter, other apps neutral, the rest the empty track), and one legend line naming each part with its
 * unit. Parts at zero stay in the legend, dimmed, so the line keeps its shape between readings.
 */
function Meter({
  title,
  total,
  headline,
  detail,
  warning,
  parts,
}: {
  title: string
  total: number
  headline: string
  detail: string
  warning?: string
  parts: Part[]
}) {
  const shown = parts.filter((part) => part.key !== 'free' && part.value > 0)
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <span className="text-caption font-medium text-muted-foreground">{title}</span>
        {warning && (
          <Pill tone="warn" size="caption" className="font-medium">
            {warning}
          </Pill>
        )}
        <span className="ml-auto flex items-baseline gap-1.5 tabular-nums" role="status">
          <span className="text-control font-semibold text-foreground">{headline}</span>
          <span className="text-caption text-muted-foreground">{detail}</span>
        </span>
      </div>
      <div
        role="img"
        aria-label={[`${headline} ${detail}`, ...parts.map((part) => `${part.label} ${part.text}`)].join(', ')}
        className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-full bg-foreground/8"
      >
        {shown.map((part) => (
          <span
            key={part.key}
            className={cn('h-full min-w-[3px] first:rounded-l-full', part.className)}
            style={{ width: percent(part.value, total) }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-3.5 gap-y-0.5 text-caption text-muted-foreground tabular-nums">
        {parts.map((part) => (
          <span key={part.key} className={cn('inline-flex items-center gap-1.5', part.value <= 0 && 'opacity-50')}>
            <span
              aria-hidden="true"
              className={cn(
                'size-2 flex-none rounded-full',
                part.key === 'free' ? 'border border-foreground/30' : part.className,
              )}
            />
            {part.label}
            <span className="text-muted-foreground">{part.text}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

const WAIT_REASONS: Record<HostRoom['waiting'][number]['why'], string> = {
  agents: 'Every agent slot is in use',
  memory: 'The host is low on memory',
  processor: 'The processor is busy, so waiting threads start one at a time',
  disk: 'The disk is nearly full',
}

/**
 * Room for agents: agents and test devices count one each, heavy commands and dev servers half, against the host's
 * limit, which follows its memory, cores and load unless the person chose one. The threads waiting for room follow,
 * first in line first, each with why it waits.
 */
function RoomMeter({ room }: { room: HostRoom }) {
  const half = (count: number) => count / 2
  const parts: Part[] = [
    { key: 'agents', label: t('Agents'), value: room.agents, text: String(room.agents), className: 'bg-primary' },
    {
      key: 'devices',
      label: t('Test devices'),
      value: room.devices,
      text: String(room.devices),
      className: 'bg-primary/60',
    },
    {
      key: 'heavy',
      label: t('Builds and tests'),
      value: half(room.heavyCommands),
      text: String(room.heavyCommands),
      className: 'bg-foreground/45',
    },
    {
      key: 'servers',
      label: t('Dev servers'),
      value: half(room.servers),
      text: String(room.servers),
      className: 'bg-foreground/25',
    },
  ]
  const used = Math.round(room.used * 10) / 10
  return (
    <div className="flex flex-col gap-2">
      <Meter
        title={t('Room for agents')}
        total={Math.max(room.limit, room.used)}
        headline={t('{0} of {1}', { 0: used, 1: room.limit })}
        detail={room.automatic ? t('limit set by the host’s memory, cores and load') : t('limit you chose')}
        {...(room.waiting.length ? { warning: t('{0} waiting', { 0: room.waiting.length }) } : {})}
        parts={parts}
      />
      {room.waiting.length > 0 && (
        <ol className="m-0 flex list-none flex-col gap-0.5 p-0 text-caption text-muted-foreground">
          {room.waiting.slice(0, 5).map((entry) => (
            <li key={entry.taskId} className="flex gap-1.5">
              <span className="tabular-nums">{entry.position}.</span>
              <span className="min-w-0 flex-1 truncate text-foreground">{entry.title}</span>
              <span className="flex-none">{t(WAIT_REASONS[entry.why])}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

/** The host's memory and CPU, each showing Ramu's threads, Ramu itself and everything else running on it. */
function HostMeters({
  memory,
  threadBytes,
  ramuBytes,
  threadCpu,
  ramuCpu,
  hostCpu,
  cores,
}: {
  memory: HostMemory | null
  threadBytes: number
  ramuBytes: number
  threadCpu: number
  ramuCpu: number
  hostCpu?: number
  cores: number
}) {
  const cpu = cpuBreakdown(threadCpu, ramuCpu, hostCpu, cores)
  const split = memory ? memoryBreakdown(memory, threadBytes, ramuBytes) : null
  const low = memory ? isLowMemory(memory) : false
  return (
    <div className="flex flex-col gap-4">
      {memory && split && (
        <Meter
          title={t('Memory')}
          total={memory.totalBytes}
          headline={memorySize(memory.totalBytes - memory.availableBytes)}
          detail={t('of {0}', { 0: memorySize(memory.totalBytes) })}
          warning={low ? t('Low memory') : undefined}
          parts={[
            {
              key: 'threads',
              label: t('Threads'),
              value: split.threads,
              text: memorySize(split.threads),
              className: 'bg-brand',
            },
            {
              key: 'ramu',
              label: t('Ramu'),
              value: split.ramu,
              text: memorySize(split.ramu),
              className: 'bg-brand/45',
            },
            {
              key: 'other',
              label: t('Other apps'),
              value: split.other,
              text: memorySize(split.other),
              className: low ? 'bg-need/70' : 'bg-foreground/25',
            },
            { key: 'free', label: t('Available'), value: split.free, text: memorySize(split.free), className: '' },
          ]}
        />
      )}
      <Meter
        title={t('CPU')}
        total={cpu.capacity}
        headline={cpuPercent(cpu.used, cores)}
        detail={cores === 1 ? t('of 1 core') : t('of {0} cores', { 0: cores })}
        parts={[
          {
            key: 'threads',
            label: t('Threads'),
            value: threadCpu,
            text: cpuPercent(threadCpu, cores),
            className: 'bg-brand',
          },
          { key: 'ramu', label: t('Ramu'), value: ramuCpu, text: cpuPercent(ramuCpu, cores), className: 'bg-brand/45' },
          {
            key: 'other',
            label: t('Other apps'),
            value: cpu.other,
            text: cpuPercent(cpu.other, cores),
            className: 'bg-foreground/25',
          },
          {
            key: 'free',
            label: t('Idle'),
            value: cpu.idle,
            text: cpuPercent(cpu.idle, cores),
            className: '',
          },
        ]}
      />
    </div>
  )
}

/** A thread's or Ramu's memory and CPU, on the same scale as the bars above. */
function Figures({ bytes, cpu, cores, busy }: { bytes: number; cpu: number; cores: number; busy?: boolean }) {
  return (
    <span className="flex flex-none flex-col items-end text-caption tabular-nums leading-tight">
      <span className="text-muted-foreground">{memorySize(bytes)}</span>
      <span className={busy ? 'text-need' : 'text-muted-foreground'}>
        {t('{0} CPU', { 0: cpuPercent(cpu, cores) })}
      </span>
    </span>
  )
}

function ItemRow({
  hostId,
  thread,
  item,
  onStopped,
}: {
  hostId: string
  thread: ThreadResources
  item: ResourceItem
  onStopped: () => void
}) {
  const [method, ...args] = stopItemCall(thread.taskId, item)
  const name = item.kind === 'agent' ? t('Agent') : item.name
  return (
    <div className="flex min-h-8 items-center gap-2 pl-3 text-caption text-muted-foreground">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="flex-none tabular-nums text-muted-foreground">{memorySize(item.rssBytes)}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        className="flex-none"
        aria-label={t('Stop {0}', { 0: name })}
        title={t('Stop {0}', { 0: name })}
        onClick={() => void anyHost(hostId, method, ...args).then(onStopped, (error) => notifyError(errorText(error)))}
      >
        <Square size={11} />
      </Button>
    </div>
  )
}

const ACTIVITY: Record<'working' | 'idle' | 'left-running', { text: string; tone: Tone }> = {
  working: { text: 'Working', tone: 'accent' },
  idle: { text: 'Idle', tone: 'neutral' },
  'left-running': { text: 'Left running', tone: 'warn' },
}

function ThreadRow({
  hostId,
  thread,
  task,
  servers: all,
  cores,
  onStopped,
}: {
  hostId: string
  thread: ThreadResources
  task?: Task
  servers: ThreadServer[]
  cores: number
  onStopped: () => void
}) {
  // Build daemons only speed up the next build: one line for all of them, apart from the servers the person may open.
  const { servers, daemons, daemonNames } = threadServerGroups(all)
  const active = useHost().id
  const { local, open: openServer } = useOpenServer(hostId)
  const stopServer = (server: ThreadServer) =>
    void anyHost(hostId, 'servers.stop', server.taskId, server.pid, server.port).then(onStopped, (error) =>
      notifyError(errorText(error)),
    )
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [stopping, setStopping] = useState(false)
  const activity = threadActivity(task, thread)
  const busy = isBusy(thread)
  const stop = async () => {
    setConfirming(false)
    setStopping(true)
    try {
      await stopThreadResources(anyHost, hostId, thread)
      onStopped()
    } catch (error) {
      notifyError(errorText(error))
    } finally {
      setStopping(false)
    }
  }
  const name = resourceThreadName(task?.title, thread)
  const title = name.copy ? t(name.text) : name.text
  const parts = thread.items.length + servers.length + (daemons.length ? 1 : 0)
  return (
    <li className="flex flex-col rounded-(--radius-s) bg-fill">
      <div className="flex min-h-12 items-center gap-2.5 px-2.5 py-1.5">
        <RowButton
          className="min-w-0 flex-1 gap-2 p-0 hover:bg-transparent"
          aria-expanded={open}
          aria-label={t('Show what {0} uses', { 0: title })}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-control text-foreground" title={title}>
              {title}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
              <Pill tone={ACTIVITY[activity].tone} size="caption" className="px-1.5 py-0 font-medium">
                {t(ACTIVITY[activity].text)}
              </Pill>
              {busy && <span className="flex-none text-need">{t('Busy')}</span>}
              {servers.length > 0 && (
                <span className="truncate">
                  {servers.length === 1 ? t('1 server') : t('{0} servers', { 0: servers.length })}
                </span>
              )}
              {daemons.length > 0 && <span className="truncate">{t('{0} build daemons', { 0: daemons.length })}</span>}
              {parts > 0 && (
                <ChevronDown
                  size={12}
                  aria-hidden="true"
                  className={cn('flex-none transition-transform motion-reduce:transition-none', !open && '-rotate-90')}
                />
              )}
            </span>
          </span>
        </RowButton>
        <Figures bytes={thread.rssBytes} cpu={thread.cpu} cores={cores} busy={busy} />
        {confirming ? (
          <Button
            size="xs"
            variant="destructive"
            className="flex-none"
            autoFocus
            onClick={() => void stop()}
            onBlur={() => setConfirming(false)}
          >
            {t('Stop?')}
          </Button>
        ) : (
          <Button
            size="xs"
            variant="outline"
            className="flex-none gap-1"
            disabled={stopping}
            title={t('Stop everything {0} left running', { 0: title })}
            onClick={() => (activity === 'working' ? setConfirming(true) : void stop())}
          >
            <Square size={10} aria-hidden="true" />
            {stopping ? t('Stopping…') : t('Stop')}
          </Button>
        )}
      </div>
      {open && parts > 0 && (
        <div className="flex flex-col border-t border-line px-2.5 py-1">
          {thread.items.map((item) => (
            <ItemRow key={item.id} hostId={hostId} thread={thread} item={item} onStopped={onStopped} />
          ))}
          {daemons.length > 0 && (
            <div className="flex min-h-8 items-center gap-2 pl-3 text-caption text-muted-foreground">
              <span
                className="min-w-0 flex-1 truncate"
                title={t('Kept up between builds; Ramu stops them once the thread has rested ten minutes.')}
              >
                {t('Build daemons')} · {daemonNames.join(', ')}
              </span>
              <Button
                variant="ghost"
                size="icon-xs"
                className="flex-none"
                aria-label={t('Stop build daemons')}
                title={t('Stop build daemons')}
                onClick={() => daemons.forEach(stopServer)}
              >
                <Square size={11} />
              </Button>
            </div>
          )}
          {servers.length > 0 && (
            <ul className="my-0 flex list-none flex-col p-0">
              {servers.map((server) => (
                <ServerRow
                  key={`${server.pid}:${server.port}`}
                  server={server}
                  local={local}
                  // The browser pane belongs to the host on screen; another host's server opens in the person's browser.
                  onOpen={(entry, external) =>
                    hostId === active ? openServer(entry, external) : local && openServer(entry, true)
                  }
                  onStop={stopServer}
                />
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

/**
 * Stops the agents of every thread with no turn in progress, which hold memory between turns; each starts again with the
 * thread's next message. Servers and terminals keep running: they may be in use.
 */
function StopIdleAgents({
  hostId,
  threads,
  onStopped,
}: {
  hostId: string
  threads: readonly ThreadResources[]
  onStopped: () => void
}) {
  const [stopping, setStopping] = useState(false)
  const idle = idleAgents(threads)
  if (!idle.taskIds.length) return null
  return (
    <Button
      variant="ghost"
      size="xs"
      className="h-6 min-h-6 px-1.5 text-caption text-muted-foreground"
      disabled={stopping}
      title={t('Each starts again with its thread’s next message. Servers and terminals keep running.')}
      onClick={() => {
        setStopping(true)
        void stopIdleThreads(anyHost, hostId, idle.taskIds)
          .then(onStopped, (error) => notifyError(errorText(error)))
          .finally(() => setStopping(false))
      }}
    >
      {stopping
        ? t('Stopping…')
        : t('Stop {0} idle agents · {1}', { 0: idle.taskIds.length, 1: memorySize(idle.bytes) })}
    </Button>
  )
}

/**
 * Each host's memory and CPU against everything running on it, then what Ramu's threads hold, heaviest first, with
 * Ramu's own share last. Multiple connected hosts switch one at a time via tabs so the panel stays compact.
 */
function ResourcesPanel() {
  useLanguage()
  const resources = useResources()
  const computers = useComputers()
  const overviews = useHostOverviews(resources.snapshots.map((entry) => entry.id))
  const asked = useResourcesRequest()
  const [selected, setSelected] = useState(asked.hostId)
  useEffect(() => {
    if (asked.hostId) setSelected(asked.hostId)
  }, [asked])
  const name = (id: string) => computers?.computers.find((computer) => computer.id === id)?.name ?? ''
  if (!resources.snapshots.length)
    return <p className="m-0 px-4 py-4 text-caption text-muted-foreground">{t('Reading resources…')}</p>
  const activeIndex = Math.max(
    0,
    resources.snapshots.findIndex((entry) => entry.id === selected),
  )
  const active = resources.snapshots[activeIndex]!
  const totals = ramuTotalUsage(active.data, active.id === resources.current ? resources.appUsage : undefined)
  const cores = Math.max(1, active.data.cores ?? 1)
  const body = (
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain max-h-[min(520px,calc(100vh-160px))]">
      <div key={active.id} className="flex flex-col gap-4 px-4 py-3.5">
        <div className="flex items-center gap-2.5 rounded-(--radius-s) bg-fill px-3 py-2.5">
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="truncate text-control font-medium text-foreground">{t('Ramu total')}</span>
            <span className="truncate text-caption text-muted-foreground tabular-nums">
              {t('Threads {0} · App & service {1}', {
                0: memorySize(totals.threadBytes),
                1: memorySize(totals.ramuBytes),
              })}
            </span>
          </span>
          <span className="flex flex-none flex-col items-end text-caption tabular-nums leading-tight" role="status">
            <span className="text-control font-semibold text-foreground">{memorySize(totals.totalBytes)}</span>
            <span className="text-muted-foreground">{t('{0} CPU', { 0: cpuPercent(totals.totalCpu, cores) })}</span>
          </span>
        </div>
        <HostMeters
          memory={active.data.memory}
          threadBytes={totals.rawThreadBytes}
          ramuBytes={totals.rawRamuBytes}
          threadCpu={totals.threadCpu}
          ramuCpu={totals.ramuCpu}
          hostCpu={active.data.hostCpu}
          cores={cores}
        />
        {active.data.room && <RoomMeter room={active.data.room} />}
        <StorageSection hostId={active.id} focus={asked.hostId === active.id ? asked.count : 0} />
        <div className="flex flex-col gap-1.5">
          <div className="flex min-h-6 items-center gap-1.5">
            <h4 className="m-0 flex flex-1 items-baseline gap-1.5 text-caption font-medium text-muted-foreground">
              {t('Running in threads')}
              {active.data.threads.length > 0 && <span className="tabular-nums">{active.data.threads.length}</span>}
            </h4>
            <StopIdleAgents hostId={active.id} threads={active.data.threads} onStopped={active.refetch} />
          </div>
          {active.data.threads.length ? (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {active.data.threads.map((thread) => (
                <ThreadRow
                  key={thread.taskId}
                  hostId={active.id}
                  thread={thread}
                  cores={cores}
                  task={overviews[activeIndex]?.data?.tasks.find((task) => task.id === thread.taskId)}
                  servers={active.servers.filter((server) => server.taskId === thread.taskId)}
                  onStopped={active.refetch}
                />
              ))}
            </ul>
          ) : (
            <p className="m-0 rounded-(--radius-s) border border-dashed border-line px-2.5 py-2 text-caption text-muted-foreground">
              {t('No thread is running anything')}
            </p>
          )}
          <div className="mt-1 flex min-h-10 items-center gap-2.5 px-2.5">
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-control text-muted-foreground">{t('Ramu')}</span>
              <span className="truncate text-caption text-muted-foreground">
                {t('The service, the app and its browser')}
              </span>
            </span>
            <Figures bytes={totals.rawRamuBytes} cpu={totals.ramuCpu} cores={cores} />
          </div>
        </div>
      </div>
    </div>
  )
  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={t('Resources')}>
      {resources.snapshots.length > 1 ? (
        <Tabs value={active.id} onValueChange={setSelected} className="min-h-0 flex-1 gap-0">
          <TabsList
            variant="line"
            aria-label={t('Hosts')}
            className="h-9! w-full flex-none justify-start gap-4 overflow-x-auto overflow-y-hidden border-b border-line px-4 py-0"
          >
            {resources.snapshots.map((entry) => (
              <TabsTrigger key={entry.id} value={entry.id} className="flex-none gap-1.5 px-0.5 text-control">
                <span>{name(entry.id) || t('This host')}</span>
                {entry.data.threads.length > 0 && (
                  <span className="text-caption tabular-nums text-muted-foreground">{entry.data.threads.length}</span>
                )}
              </TabsTrigger>
            ))}
          </TabsList>
          {body}
        </Tabs>
      ) : (
        body
      )}
    </section>
  )
}

/**
 * Memory and what holds it, per host and thread, from the status bar beside notifications, where running work is
 * stopped too. The figures are read only while the panel is open.
 */
export function ResourcesStatus() {
  useLanguage()
  const [open, setOpen] = useState(false)
  const panelRef = useStatusPanel('resources', open)
  const asked = useResourcesRequest()
  useEffect(() => {
    if (asked.count) setOpen(true)
  }, [asked])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className="min-w-7 flex-none h-[22px] min-h-[22px] border-0 rounded-(--radius-s) bg-transparent px-1.5 py-0 text-muted-foreground hover:bg-hover hover:text-foreground aria-expanded:text-foreground aria-expanded:bg-hover [&_svg]:size-3.5"
          />
        }
        aria-label={t('Resources')}
        title={t('Resources')}
      >
        <MemoryStick data-icon="inline-start" />
      </PopoverTrigger>
      <PopoverContent
        ref={panelRef}
        side="top"
        align="end"
        sideOffset={8}
        className="flex flex-col w-[460px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-48px)] overflow-hidden gap-0 p-0 rounded-(--radius-m) bg-card text-foreground text-body ring-0 shadow-(--shadow-float)"
      >
        <PopoverHeader className="flex-row flex-none items-center gap-3 px-3.5 py-2.5">
          <PopoverTitle className="m-0 flex-1 text-control leading-5 font-semibold">{t('Resources')}</PopoverTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-6 min-h-6 border-0 bg-transparent hover:bg-transparent shadow-none text-muted-foreground hover:text-foreground"
            aria-label={t('Close resources')}
            onClick={() => setOpen(false)}
          >
            <X data-icon="inline-start" />
          </Button>
        </PopoverHeader>
        <Separator />
        {open && <ResourcesPanel />}
      </PopoverContent>
    </Popover>
  )
}
