import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bot,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Cpu,
  ExternalLink,
  Globe,
  Layers,
  MemoryStick,
  Smartphone,
  Square,
  SquareTerminal,
} from '@/icons'
import {
  cpuBreakdown,
  cpuPercent,
  lastThreadHost,
  noteThreadHost,
  idleAgents,
  isBusy,
  isLowMemory,
  memoryBreakdown,
  memorySize,
  ramuTotalUsage,
  resourceThreadName,
  PAUSED_REASONS,
  ROOM_WAIT_REASONS,
  roomBreakdown,
  roomLineValues,
  roomLines,
  roomSummary,
  stopItemCall,
  stopThreadResources,
  threadActivity,
  threadServerGroups,
  NOTICEABLE_PAUSE_MS,
  type HostMemory,
  type HostRoom,
  type ResourceItem,
  type ServiceResponsiveness,
  type ThreadResources,
} from '@ramu/shared/resources'
import { roomAction, waitDuration } from '@ramu/shared/chat/threadStatus'
import { serverName, serverUrl, type ThreadServer } from '@ramu/shared/servers'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { STATUS_BUTTON_CLASS } from '@/components/button-classes'
import { HostPicker } from '@/components/host-picker'
import { MeterLegend, MeterTrack, type LegendEntry } from '@/components/meter'
import { PageHeader } from '@/components/page-header'
import { RowButton } from '@/components/row-button'
import { StatusGlyph } from '@/components/status-glyph'
import { notifyError } from './Notifications'
import { t, useLanguage } from '../i18n'
import { ownHostId } from '../hosts'
import { invokeOn, ramu } from '../ipc'
import { errorText } from '../lib/errors'
import { RamuGlyph } from '../Brand'
import { ProviderIcon } from '../models/ProviderIcon'
import { useEscapeLeavesThread } from '../navigation/leaveThread'
import { useComputers } from '../workspace/computers'
import { useHostOverviews } from '../workspace/hostOverview'
import { HostProvider, useHost } from '../workspace/HostProvider'
import { useWorkspace } from '../workspace/workspace'
import { StartNowButton } from './HostNotes'
import { useOpenServer } from './ThreadServers'
import { StorageSection } from './StorageSection'
import { cn } from 'cn'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { showsThread } from '@ramu/shared/sections'
import { Pill, type Tone } from '@/components/tone'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const POLL_MS = 5000

/**
 * Resources is a page of Work drawn over the pane: whether it is open, the host a link named (empty when none did), and
 * a count so the same host can be asked again, which scrolls to Storage. Kept on this device only.
 */
let page: { open: boolean; hostId: string; count: number } = { open: false, hostId: '', count: 0 }
const pageListeners = new Set<() => void>()
const subscribePage = (listener: () => void) => {
  pageListeners.add(listener)
  return () => pageListeners.delete(listener)
}
const publishPage = (next: typeof page) => {
  page = next
  for (const listener of pageListeners) listener()
}

/** Opens the Resources page, on that host's figures when one is named (Needs you's low-disk row names it). */
export function openResources(hostId = '') {
  publishPage({ open: true, hostId, count: hostId ? page.count + 1 : page.count })
}

/** Leaves the Resources page; the shell calls it when the person picks a place in the sidebar. */
export function closeResources() {
  if (page.open) publishPage({ ...page, open: false })
}

const useResourcesPage = () => useSyncExternalStore(subscribePage, () => page)

/** One host's resource figures, under the key every reader of them shares, so two views never read `ps` twice. */
export const resourcesQuery = (hostId: string) => ({
  queryKey: ['resources', hostId],
  queryFn: () => invokeOn(hostId, 'resources.snapshot'),
  retry: false,
})

/**
 * Figures for every connected owner host, read only while this hook is mounted, so a closed page runs no `ps`. This
 * computer comes first. The sidebar's host filter plays no part: what a machine holds matters whatever it lists.
 */
function useResources() {
  const computers = useComputers()
  const own = ownHostId()
  const ids = (computers?.computers ?? [])
    .filter((computer) => computer.status === 'connected')
    .map((computer) => computer.id)
    .sort((a, b) => Number(b === own) - Number(a === own))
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
    waiting: ids.filter((_, index) => queries[index]?.isPending),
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

/** One reading: its icon, name and headline, the 4px meter of its parts, and the legend naming each part. */
function ResourceMeter({
  icon,
  title,
  total,
  headline,
  detail,
  warning,
  parts,
  note,
}: {
  icon: ReactNode
  title: string
  total: number
  headline: string
  detail?: string
  warning?: string
  parts: (LegendEntry & { value: number })[]
  /** Said at the legend's end, such as where the limit comes from. */
  note?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-control">
        <span className="flex flex-none text-(--text-3) [&_svg]:size-3.5" aria-hidden="true">
          {icon}
        </span>
        <span className="font-medium text-foreground">{title}</span>
        {warning && <Pill tone="warn">{warning}</Pill>}
        <span className="ml-auto flex items-baseline gap-1.5 tabular-nums" role="status">
          <span className="font-semibold text-foreground">{headline}</span>
          {detail && <span className="text-caption text-(--text-3)">{detail}</span>}
        </span>
      </div>
      <MeterTrack
        total={total}
        label={[`${headline} ${detail ?? ''}`.trim(), ...parts.map((part) => `${part.label} ${part.text}`)].join(', ')}
        parts={parts.filter((part) => part.className)}
      />
      <div className="flex flex-wrap items-baseline gap-x-3.5">
        <MeterLegend entries={parts.map((part) => ({ ...part, off: part.value <= 0 }))} />
        {note && <span className="ml-auto text-caption text-(--text-3)">{note}</span>}
      </div>
    </div>
  )
}

/**
 * The person keeps pushing past their own limit with Start now on a calm host: Automatic would allow as many now and
 * rises while the host stays calm. Opens the setting rather than changing it, and is not offered again once dismissed.
 */
function AutomaticTip({ hostId, automatic }: { hostId: string; automatic: number }) {
  const queries = useQueryClient()
  const dismiss = () =>
    void invokeOn(hostId, 'resources.dismissAutomaticTip')
      .then(() => queries.invalidateQueries({ queryKey: resourcesQuery(hostId).queryKey }))
      .catch((reason: unknown) => notifyError(errorText(reason), t('Resources')))
  const open = () =>
    window.dispatchEvent(
      new CustomEvent('ramu:settings', {
        detail: { section: 'system', target: 'Agents running at once', host: hostId },
      }),
    )
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-(--line) px-2.5 py-1.5">
      <p className="m-0 min-w-0 flex-1 text-caption text-(--text-2)">
        {t(
          'You keep using Start now while this host has room. Automatic would run {0} now and more while the host stays calm.',
          { 0: automatic },
        )}
      </p>
      <Button variant="secondary" size="xs" onClick={open}>
        {t('Open settings')}
      </Button>
      <Button variant="ghost" size="xs" onClick={dismiss}>
        {t('Dismiss')}
      </Button>
    </div>
  )
}

/**
 * Room for agents: agents and test devices count one each, heavy commands and dev servers half, against the host's
 * limit, which follows its memory, cores and load unless the person chose one. The threads waiting for room follow,
 * first in line first, each with why it waits and Start now.
 */
function RoomMeter({ hostId, room, tasks }: { hostId: string; room: HostRoom; tasks: readonly Task[] }) {
  const breakdown = roomBreakdown(room)
  const summary = roomSummary(room)
  return (
    <div className="flex flex-col gap-1.5">
      <ResourceMeter
        icon={<Layers />}
        title={t('Room for agents')}
        total={breakdown.total}
        headline={t(summary.headline, summary.values)}
        note={t(summary.note)}
        {...(room.waiting.length ? { warning: t('{0} waiting', { 0: room.waiting.length }) } : {})}
        parts={[
          {
            key: 'agents',
            label: t('Agents'),
            value: breakdown.agents,
            text: String(breakdown.agents),
            className: 'bg-(--run)',
          },
          ...(room.subagents
            ? [
                {
                  key: 'subagents',
                  label: t('Subagents'),
                  value: breakdown.subagents,
                  text: String(breakdown.subagents),
                  className: 'bg-(--run)/85',
                },
              ]
            : []),
          {
            key: 'devices',
            label: t('Test devices'),
            value: breakdown.devices,
            text: String(breakdown.devices),
            className: 'bg-(--run)/70',
          },
          {
            key: 'heavy',
            label: t('Builds and tests'),
            value: breakdown.heavy,
            text: String(breakdown.heavy),
            className: 'bg-(--run)/45',
          },
          {
            key: 'servers',
            label: t('Dev servers'),
            value: breakdown.servers,
            text: String(breakdown.servers),
            className: 'bg-(--line-2)',
          },
        ]}
      />
      {roomLines(room).map((line) => (
        <p key={line.key} className="m-0 text-caption text-(--text-3)">
          {t(line.text, roomLineValues(line, t))}
        </p>
      ))}
      {room.suggestAutomatic && <AutomaticTip hostId={hostId} automatic={room.suggestAutomatic.automatic} />}
      {room.apps && room.apps.running + room.apps.waiting > 0 && (
        <p className="m-0 text-caption text-(--text-3)">
          {room.apps.waiting
            ? t('Apps and browsers: {0} of {1} open · {2} waiting', {
                0: room.apps.running,
                1: room.apps.limit,
                2: room.apps.waiting,
              })
            : t('Apps and browsers: {0} of {1} open', { 0: room.apps.running, 1: room.apps.limit })}
        </p>
      )}
      {!!room.unheld?.length && (
        <p className="m-0 text-caption text-(--text-3)">
          {t('{0} commands aren’t held: builds and tests they start run at once.', { 0: room.unheld.join(', ') })}
        </p>
      )}
      {!!room.paused?.length && (
        <HostProvider hostId={hostId}>
          <ul className="m-0 flex list-none flex-col p-0">
            {room.paused.map((entry) => (
              <li key={entry.taskId} className="flex h-7 items-center gap-2 text-caption text-(--text-3)">
                <StatusGlyph status="idle" size={12} label={null} />
                <span className="min-w-0 flex-1 truncate text-control text-foreground">{entry.title}</span>
                <span className="min-w-0 flex-none truncate">{t(PAUSED_REASONS[entry.why])}</span>
                <StartNowButton taskId={entry.taskId} action="resume" />
              </li>
            ))}
          </ul>
        </HostProvider>
      )}
      {room.waiting.length > 0 && (
        <HostProvider hostId={hostId}>
          <ol className="m-0 flex list-none flex-col p-0">
            {room.waiting.slice(0, 5).map((entry) => {
              const task = tasks.find((candidate) => candidate.id === entry.taskId)
              return (
                <li key={entry.taskId} className="flex h-7 items-center gap-2 text-caption text-(--text-3)">
                  <span className="tabular-nums">{entry.position}.</span>
                  <StatusGlyph status="idle" size={12} label={null} />
                  <span className="min-w-0 flex-1 truncate text-control text-foreground">{entry.title}</span>
                  <span className="min-w-0 flex-none truncate">
                    {t(ROOM_WAIT_REASONS[entry.why])}
                    {waitDuration(entry.since) ? ` · ${waitDuration(entry.since)}` : ''}
                  </span>
                  <StartNowButton taskId={entry.taskId} action={roomAction(task) ?? 'start'} />
                </li>
              )
            })}
          </ol>
        </HostProvider>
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
    <>
      {memory && split && (
        <ResourceMeter
          icon={<MemoryStick />}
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
              className: low ? 'bg-need/70' : 'bg-(--line-2)',
            },
            { key: 'free', label: t('Available'), value: split.free, text: memorySize(split.free), className: '' },
          ]}
        />
      )}
      <ResourceMeter
        icon={<Cpu />}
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
            className: 'bg-(--line-2)',
          },
          { key: 'free', label: t('Idle'), value: cpu.idle, text: cpuPercent(cpu.idle, cores), className: '' },
        ]}
      />
    </>
  )
}

/** How promptly the host's service has answered over the last minute; a pause there keeps every window waiting. */
function ServiceLine({ value }: { value: ServiceResponsiveness }) {
  return (
    <div className="flex h-7 items-center gap-1.5 text-caption" role="status">
      <span className="flex-1 font-semibold text-(--text-3)">{t('Service responsiveness')}</span>
      <span className={cn('tabular-nums', value.maxMs >= NOTICEABLE_PAUSE_MS ? 'text-need' : 'text-(--text-2)')}>
        {t('p99 {0} ms · busiest pause {1} ms', { 0: Math.round(value.p99Ms), 1: Math.round(value.maxMs) })}
      </span>
    </div>
  )
}

/** Memory and CPU on one line, on the same scale as the meters above; the CPU turns amber while it is busy. */
function Figures({ bytes, cpu, cores, busy }: { bytes: number; cpu?: number; cores: number; busy?: boolean }) {
  return (
    <span className="w-[100px] flex-none text-right text-caption tabular-nums text-(--text-2)">
      {memorySize(bytes)}
      {cpu !== undefined && <span className={busy ? 'text-need' : 'text-(--text-3)'}> · {cpuPercent(cpu, cores)}</span>}
    </span>
  )
}

const ITEM_ICON: Record<ResourceItem['kind'], ReactNode> = {
  agent: <Bot />,
  terminal: <SquareTerminal />,
  command: <SquareTerminal />,
  device: <Smartphone />,
}

/** One line under an open thread: what it is, on the thread's tree line, with its stop button at the end. */
function SubRow({
  icon,
  children,
  figures,
  actions,
}: {
  icon: ReactNode
  children: ReactNode
  figures?: ReactNode
  actions: ReactNode
}) {
  return (
    <div className="relative flex h-[30px] items-center gap-2 pr-2 pl-[34px] text-caption text-(--text-2) before:absolute before:inset-y-0 before:left-4 before:w-px before:bg-(--line)">
      <span className="flex flex-none text-(--text-3) [&_svg]:size-[13px]" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {figures}
      {actions}
    </div>
  )
}

function StopButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon-xs" className="flex-none" aria-label={label} title={label} onClick={onClick}>
      <Square size={11} />
    </Button>
  )
}

/**
 * Apps, browsers and jobs a thread's work left running after whatever started them exited, each with Stop. Ramu closes
 * a thread's apps and browsers when its turn ends, so what shows here is what that missed or what is not an app. A
 * host that does not report them shows nothing.
 */
function Leftovers({ hostId, tasks }: { hostId: string; tasks: readonly Task[] }) {
  const query = useQuery({
    queryKey: ['servers', hostId, 'leftovers'],
    queryFn: () => invokeOn(hostId, 'servers.leftovers'),
    refetchInterval: POLL_MS,
    retry: false,
  })
  const leftovers = query.data ?? []
  if (!leftovers.length) return null
  return (
    <div className="mt-1 flex flex-col">
      <h3 className="m-0 flex h-7 items-baseline gap-1.5 text-caption font-semibold text-(--text-3)">
        {t('Left running after its thread moved on')}
        <span className="font-normal tabular-nums">{leftovers.length}</span>
      </h3>
      <ul className="m-0 flex list-none flex-col p-0">
        {leftovers.map((entry) => {
          const title = tasks.find((task) => task.id === entry.taskId)?.title
          return (
            <li key={entry.container ?? entry.pid} className="flex h-9 items-center gap-2 pr-1.5 pl-2">
              <span className="w-4 flex-none" />
              <span className="min-w-0 flex-1 truncate text-control text-foreground">
                {entry.detail ? `${t(entry.name)} ${entry.detail}` : t(entry.name)}
                <span className="ml-1.5 text-caption text-(--text-3)">{title ?? t('Its thread is gone')}</span>
              </span>
              {entry.rssBytes ? (
                <span className="flex-none text-caption text-(--text-3) tabular-nums">
                  {memorySize(entry.rssBytes)}
                </span>
              ) : null}
              <StopButton
                label={t('Stop {0}', { 0: t(entry.name) })}
                onClick={() =>
                  void (
                    entry.container
                      ? anyHost(hostId, 'servers.stopLeftover', 0, entry.container)
                      : anyHost(hostId, 'servers.stopLeftover', entry.pid)
                  ).then(
                    () => void query.refetch(),
                    (error) => notifyError(errorText(error)),
                  )
                }
              />
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const ACTIVITY: Record<'working' | 'idle' | 'left-running', { text: string; tone: Tone }> = {
  working: { text: 'Working', tone: 'accent' },
  idle: { text: 'Idle', tone: 'neutral' },
  'left-running': { text: 'Left running', tone: 'warn' },
}

/** A thread on one 36px row (what it is doing, its figures and Stop); opening it lists what it runs beneath. */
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
  const ws = useWorkspace()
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
  // The browser pane belongs to the host on screen; another host's server opens in the person's browser.
  const openOne = (server: ThreadServer, external: boolean) => {
    if (hostId !== active) return local && openServer(server, true)
    openServer(server, external)
    if (external) return
    closeResources()
    ws.openTask(server.taskId)
  }
  return (
    <li className="flex flex-col">
      <div
        className={cn(
          'flex h-9 items-center gap-2 rounded-(--radius-row) pr-1.5 hover:bg-hover',
          open && 'bg-(--selected) hover:bg-(--selected)',
        )}
      >
        <RowButton
          className="h-9 min-w-0 flex-1 gap-2 py-0 pr-0 pl-2 hover:bg-transparent"
          aria-expanded={parts > 0 ? open : undefined}
          aria-label={t('Show what {0} uses', { 0: title })}
          disabled={!parts}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="flex w-4 flex-none justify-center text-(--text-3)" aria-hidden="true">
            {parts > 0 && (open ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
          </span>
          <span className="min-w-0 max-w-[50%] flex-[0_1_auto] truncate text-control text-foreground" title={title}>
            {title}
          </span>
          <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden text-caption text-(--text-3)">
            <Pill tone={ACTIVITY[activity].tone}>{t(ACTIVITY[activity].text)}</Pill>
            {busy && <span className="flex-none text-need">{t('Busy')}</span>}
            {servers.length > 0 && (
              <span className="truncate">
                {servers.length === 1 ? t('1 server') : t('{0} servers', { 0: servers.length })}
              </span>
            )}
            {daemons.length > 0 && <span className="truncate">{t('{0} build daemons', { 0: daemons.length })}</span>}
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
        <div className="flex flex-col">
          {thread.items.map((item) => {
            const [method, ...args] = stopItemCall(thread.taskId, item)
            const itemName = item.kind === 'agent' ? t('Agent') : item.name
            return (
              <SubRow
                key={item.id}
                icon={
                  item.kind === 'agent' && item.provider ? (
                    <ProviderIcon provider={item.provider} size={13} />
                  ) : (
                    ITEM_ICON[item.kind]
                  )
                }
                figures={<Figures bytes={item.rssBytes} cores={cores} />}
                actions={
                  <StopButton
                    label={t('Stop {0}', { 0: itemName })}
                    onClick={() =>
                      void anyHost(hostId, method, ...args).then(onStopped, (error) => notifyError(errorText(error)))
                    }
                  />
                }
              >
                <span className={cn(item.kind !== 'agent' && 'font-mono')}>{itemName}</span>
              </SubRow>
            )
          })}
          {daemons.length > 0 && (
            <SubRow
              icon={<Layers />}
              actions={<StopButton label={t('Stop build daemons')} onClick={() => daemons.forEach(stopServer)} />}
            >
              <span title={t('Kept up between builds; Ramu stops them once the thread has rested ten minutes.')}>
                {t('Build daemons')} · {daemonNames.join(', ')}
              </span>
            </SubRow>
          )}
          {servers.map((server) => {
            const address = serverUrl(server).replace('http://', '')
            return (
              <SubRow
                key={`${server.pid}:${server.port}`}
                icon={<Globe />}
                actions={
                  <>
                    {server.web && (
                      <Button
                        size="xs"
                        variant="ghost"
                        className="flex-none gap-1"
                        title={
                          local
                            ? t('Open in the browser pane. ⌘-click for your browser.')
                            : t('Open in the browser pane.')
                        }
                        onClick={(event) => openOne(server, event.metaKey || event.ctrlKey)}
                      >
                        {t('Open')}
                        <ExternalLink size={11} aria-hidden="true" />
                      </Button>
                    )}
                    <StopButton label={t('Stop {0}', { 0: address })} onClick={() => stopServer(server)} />
                  </>
                }
              >
                <span className="font-mono">{address}</span>{' '}
                <span className="text-(--text-3)">
                  {serverName(server)}
                  {server.orphaned && <span className="text-need"> · {t('Outlived what started it')}</span>}
                </span>
              </SubRow>
            )
          })}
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
      variant="outline"
      size="sm"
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
 * Resources, a page of Work: a host switch in the header; on the left the host's memory, CPU and room for agents as
 * meters, then what Ramu's threads hold, heaviest first, with Ramu's own share last; Storage and Free up space on the
 * right. Drawn over the pane while open; opening a thread or a place, or Esc, leaves it.
 */
export function ResourcesPage() {
  useLanguage()
  const state = useResourcesPage()
  const ws = useWorkspace()
  const { id: shownHost } = useHost()
  const threadOpen = !ws.composing && !!ws.ui.activeTaskId && showsThread(ws.ui, false)
  useEffect(() => {
    if (threadOpen) noteThreadHost(shownHost)
  }, [threadOpen, shownHost, ws.ui.activeTaskId])
  // Opening a thread or another place from anywhere (the palette, a notification) leaves the page.
  const where = `${ws.ui.sidebar}:${ws.ui.activeTaskId ?? ''}`
  const openedAt = useRef(where)
  useEffect(() => {
    if (!state.open) openedAt.current = where
    else if (where !== openedAt.current) closeResources()
  }, [state.open, where])
  useEscapeLeavesThread(state.open, closeResources)
  if (!state.open) return null
  return (
    <div className="absolute inset-0 z-20 flex flex-col overflow-hidden rounded-[inherit] bg-surface">
      <ResourcesPanel asked={state} />
    </div>
  )
}

function ResourcesPanel({ asked }: { asked: { hostId: string; count: number } }) {
  const resources = useResources()
  const computers = useComputers()
  const overviews = useHostOverviews(resources.snapshots.map((entry) => entry.id))
  const [selected, setSelected] = useState(asked.hostId)
  useEffect(() => {
    if (asked.hostId) setSelected(asked.hostId)
  }, [asked])
  const [start] = useState(() => lastThreadHost() ?? ownHostId())
  const name = (id: string) => computers?.computers.find((computer) => computer.id === id)?.name || t('This host')
  // The host to show, else this computer. One still being read is waited for, so another's rows never stand in for it.
  const wanted = [selected || start, ownHostId()].find(
    (id) => resources.waiting.includes(id) || resources.snapshots.some((entry) => entry.id === id),
  )
  const activeIndex = wanted ? resources.snapshots.findIndex((entry) => entry.id === wanted) : 0
  const active = resources.snapshots[activeIndex]
  const header = (
    <PageHeader
      title={
        <>
          <Button
            variant="ghost"
            className="-ml-2 gap-1.5 px-2 font-normal text-(--text-2)"
            onClick={() => {
              closeResources()
              window.dispatchEvent(new CustomEvent('ramu:section', { detail: 'threads' }))
            }}
          >
            <Briefcase size={15} aria-hidden="true" />
            {t('Threads')}
          </Button>
          <ChevronRight size={13} className="flex-none text-(--text-3)" aria-hidden="true" />
          <h1 className="m-0 text-control font-semibold text-foreground">{t('Resources')}</h1>
          {resources.snapshots.length > 1 && active && (
            <HostPicker
              label={t('Hosts')}
              className="ml-2"
              value={active.id}
              onChange={setSelected}
              hosts={resources.snapshots.map((entry) => ({
                id: entry.id,
                name: name(entry.id),
                status: computers?.computers.find((computer) => computer.id === entry.id)?.status ?? 'connected',
                count: entry.data.threads.length,
              }))}
            />
          )}
        </>
      }
      actions={<span className="text-caption whitespace-nowrap text-(--text-3)">{t('Live · every 5 s')}</span>}
    />
  )
  if (!active)
    return (
      <>
        {header}
        <p className="m-0 px-6 py-4 text-caption text-muted-foreground" role="status">
          {t('Reading resources…')}
        </p>
      </>
    )
  const totals = ramuTotalUsage(active.data, active.id === resources.current ? resources.appUsage : undefined)
  const cores = Math.max(1, active.data.cores ?? 1)
  const tasks = overviews[activeIndex]?.data?.tasks ?? []
  return (
    <>
      {header}
      <div
        key={active.id}
        className="grid min-h-0 flex-1 grid-cols-[minmax(0,540px)_minmax(0,1fr)] overflow-hidden max-[1100px]:grid-cols-1 max-[1100px]:overflow-y-auto"
      >
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r border-line px-5 py-4 max-[1100px]:overflow-visible max-[1100px]:border-r-0">
          <div className="flex h-12 flex-none items-center gap-2.5 rounded-(--radius-m) bg-(--sunken) px-3 shadow-[inset_0_0_0_1px_var(--line)]">
            <RamuGlyph size={14} className="flex-none text-foreground" />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-control font-medium text-foreground">{t('Ramu total')}</span>
              <span className="truncate text-caption text-(--text-3) tabular-nums">
                {t('Threads {0} · App & service {1}', {
                  0: memorySize(totals.threadBytes),
                  1: memorySize(totals.ramuBytes),
                })}
              </span>
            </span>
            <span className="flex flex-none flex-col items-end leading-tight tabular-nums" role="status">
              <span className="text-body font-semibold text-foreground">{memorySize(totals.totalBytes)}</span>
              <span className="text-caption text-(--text-3)">
                {t('{0} CPU', { 0: cpuPercent(totals.totalCpu, cores) })}
              </span>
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
          {active.data.responsiveness && <ServiceLine value={active.data.responsiveness} />}
          {active.data.room && <RoomMeter hostId={active.id} room={active.data.room} tasks={tasks} />}
          <div className="flex flex-col">
            <div className="mb-0.5 flex h-7 items-center gap-1.5">
              <h3 className="m-0 flex flex-1 items-baseline gap-1.5 text-caption font-semibold text-(--text-3)">
                {t('Running in threads')}
                {active.data.threads.length > 0 && (
                  <span className="font-normal tabular-nums">{active.data.threads.length}</span>
                )}
              </h3>
              <StopIdleAgents hostId={active.id} threads={active.data.threads} onStopped={active.refetch} />
            </div>
            {active.data.threads.length ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {active.data.threads.map((thread) => (
                  <ThreadRow
                    key={thread.taskId}
                    hostId={active.id}
                    thread={thread}
                    cores={cores}
                    task={tasks.find((task) => task.id === thread.taskId)}
                    servers={active.servers.filter((server) => server.taskId === thread.taskId)}
                    onStopped={active.refetch}
                  />
                ))}
              </ul>
            ) : (
              <p className="m-0 flex h-9 items-center px-2 text-caption text-(--text-3)">
                {t('No thread is running anything')}
              </p>
            )}
            <Leftovers hostId={active.id} tasks={tasks} />
            <div className="mt-1 flex h-9 items-center gap-2 pr-1.5 pl-2">
              <span className="flex w-4 flex-none justify-center">
                <RamuGlyph size={13} className="text-foreground" />
              </span>
              <span className="min-w-0 flex-1 truncate text-control text-(--text-2)">
                {t('Ramu')}
                <span className="ml-1.5 text-caption text-(--text-3)">{t('The service, the app and its browser')}</span>
              </span>
              <Figures bytes={totals.rawRamuBytes} cpu={totals.ramuCpu} cores={cores} />
              {/* Holds the Stop column's width, so Ramu's figures line up with the threads' above. */}
              <span className="w-[58px] flex-none" />
            </div>
          </div>
        </div>
        <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain px-6 py-4 max-[1100px]:overflow-visible">
          <StorageSection hostId={active.id} focus={asked.hostId === active.id ? asked.count : 0} />
        </div>
      </div>
    </>
  )
}

/** The status bar's way to Resources, beside notifications: it opens the page, and closes it again while it is open. */
export function ResourcesStatus() {
  useLanguage()
  const { open } = useResourcesPage()
  return (
    <Button
      variant="ghost"
      className={`${STATUS_BUTTON_CLASS} min-w-7`}
      aria-label={t('Resources')}
      aria-pressed={open}
      title={t('Resources')}
      onClick={() => (open ? closeResources() : openResources())}
    >
      <MemoryStick data-icon="inline-start" />
    </Button>
  )
}
