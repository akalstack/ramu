import { hostPlaceName } from '@/components/host-picker'
import { LoadingLine } from '@/components/loading-line'
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  Bot,
  Briefcase,
  ChevronDown,
  ChevronRight,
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
  hostWaits,
  PAUSED_REASONS,
  waitReason,
  stopItemCall,
  stopThreadResources,
  threadActivity,
  threadServerGroups,
  isSlowService,
  waitingLine,
  type HostWaits,
  type ResourceItem,
  type ThreadResources,
} from '@ramu/shared/resources'
import { roomAction, waitDuration } from '@ramu/shared/chat/threadStatus'
import { serverName, serverUrl, type ThreadServer } from '@ramu/shared/servers'
import type { Task } from '@ramu/shared/types'
import { Button } from '@/components/desktop-button'
import { STATUS_BUTTON_CLASS } from '@/components/button-classes'
import { HostPicker } from '@/components/host-picker'
import { MeterTrack } from '@/components/meter'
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
import { Pill } from '@/components/tone'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const anyHost = invokeOn as unknown as Invoke

const POLL_MS = 5000
const MB = 1024 * 1024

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

/** One reading of the host: its name, how much is in use, and a bar. */
function ResourceMeter({
  title,
  used,
  total,
  figure,
  warning,
}: {
  title: string
  used: number
  total: number
  figure: string
  warning?: string
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-control">
        <span className="font-medium text-foreground">{title}</span>
        {warning && <Pill tone="warn">{warning}</Pill>}
        <span className="ml-auto tabular-nums text-foreground" role="status">
          {figure}
        </span>
      </div>
      <MeterTrack
        total={total}
        label={`${title} ${figure}`}
        parts={[{ key: 'used', value: used, className: warning ? 'bg-need/70' : 'bg-brand' }]}
      />
    </div>
  )
}

/**
 * One line saying that work waits and why, or that commands stand still; it opens to each of them with Start now.
 * Nothing while nothing waits.
 */
function WaitingWork({ hostId, waits, tasks }: { hostId: string; waits?: HostWaits; tasks: readonly Task[] }) {
  const [open, setOpen] = useState(false)
  const line = waits && waitingLine(waits)
  if (!line) return null
  return (
    <div className="flex flex-col">
      <RowButton
        className="h-8 gap-2 px-2 py-0 text-control text-foreground"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <StatusGlyph status="idle" size={12} label={null} />
        <span className="min-w-0 truncate">
          {t(line.count.text, line.count.values)} · {t(line.why)}
        </span>
        <span className="flex-none text-(--text-3)" aria-hidden="true">
          {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        </span>
      </RowButton>
      {open && (
        <HostProvider hostId={hostId}>
          <ul className="m-0 flex list-none flex-col p-0">
            {(waits.paused ?? []).map((entry) => (
              <li key={entry.taskId} className="flex h-7 items-center gap-2 pr-1.5 pl-[28px] text-caption">
                <span className="min-w-0 flex-1 truncate text-control text-foreground">{entry.title}</span>
                <span className="min-w-0 flex-none truncate text-(--text-3)">{t(PAUSED_REASONS[entry.why])}</span>
                <StartNowButton taskId={entry.taskId} action="resume" />
              </li>
            ))}
            {waits.waiting.map((entry) => {
              const reason = waitReason(entry)
              return (
                <li key={entry.taskId} className="flex h-7 items-center gap-2 pr-1.5 pl-[28px] text-caption">
                  <span className="min-w-0 flex-1 truncate text-control text-foreground">{entry.title}</span>
                  <span className="min-w-0 flex-none truncate text-(--text-3)">
                    {t(reason.text, reason.values)}
                    {waitDuration(entry.since) ? ` · ${waitDuration(entry.since)}` : ''}
                  </span>
                  <StartNowButton
                    taskId={entry.taskId}
                    action={roomAction(tasks.find((task) => task.id === entry.taskId)) ?? 'start'}
                  />
                </li>
              )
            })}
          </ul>
        </HostProvider>
      )}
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

const ACTIVITY_GLYPH = { working: 'running', idle: 'idle', 'left-running': 'needs-you' } as const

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
          <StatusGlyph
            status={ACTIVITY_GLYPH[activity]}
            size={12}
            label={activity === 'left-running' ? null : undefined}
          />
          <span className="min-w-0 flex-[0_1_auto] truncate text-control text-foreground" title={title}>
            {title}
          </span>
          {activity === 'left-running' && <span className="flex-none text-caption text-need">{t('Left running')}</span>}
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
      {stopping ? t('Stopping…') : t('Stop {0} idle · {1}', { 0: idle.taskIds.length, 1: memorySize(idle.bytes) })}
    </Button>
  )
}

/**
 * Resources, a page of Work: a host switch in the header; on the left whether the host is short of memory or
 * processor, then what uses it, threads heaviest first and Ramu and other apps last; Storage and Free up space on the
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
  const name = (id: string) => hostPlaceName(id, computers?.computers.find((computer) => computer.id === id)?.name)
  // The host to show, else this computer. One still being read is waited for, so another's rows never stand in for it.
  const wanted = [selected || start, ownHostId()].find(
    (id) => resources.waiting.includes(id) || resources.snapshots.some((entry) => entry.id === id),
  )
  const activeIndex = wanted ? resources.snapshots.findIndex((entry) => entry.id === wanted) : 0
  const active = resources.snapshots[activeIndex]
  const header = (
    <PageHeader
      before={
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
        </>
      }
      title={t('Resources')}
      after={
        resources.snapshots.length > 1 &&
        active && (
          <HostPicker
            label={t('Hosts')}
            value={active.id}
            onChange={setSelected}
            hosts={resources.snapshots.map((entry) => ({
              id: entry.id,
              name: name(entry.id),
              status: computers?.computers.find((computer) => computer.id === entry.id)?.status ?? 'connected',
              count: entry.data.threads.length,
            }))}
          />
        )
      }
    />
  )
  if (!active)
    return (
      <>
        {header}
        <LoadingLine label={t('Reading resources…')} />
      </>
    )
  const totals = ramuTotalUsage(active.data, active.id === resources.current ? resources.appUsage : undefined)
  const cores = Math.max(1, active.data.cores ?? 1)
  const tasks = overviews[activeIndex]?.data?.tasks ?? []
  const cpu = cpuBreakdown(totals.threadCpu, totals.ramuCpu, active.data.hostCpu, cores)
  const others = {
    bytes: active.data.memory
      ? memoryBreakdown(active.data.memory, totals.rawThreadBytes, totals.rawRamuBytes).other
      : 0,
  }
  return (
    <>
      {header}
      <div className="@container flex min-h-0 flex-1 flex-col">
        <div
          key={active.id}
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,540px)_minmax(0,1fr)] overflow-hidden @max-[860px]:auto-rows-max @max-[860px]:grid-cols-1 @max-[860px]:overflow-y-auto"
        >
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain border-r border-line px-5 py-4 @max-[860px]:overflow-visible @max-[860px]:border-r-0">
            {active.data.memory && (
              <ResourceMeter
                title={t('Memory')}
                used={active.data.memory.totalBytes - active.data.memory.availableBytes}
                total={active.data.memory.totalBytes}
                figure={t('{0} of {1}', {
                  0: memorySize(active.data.memory.totalBytes - active.data.memory.availableBytes),
                  1: memorySize(active.data.memory.totalBytes),
                })}
                warning={isLowMemory(active.data.memory) ? t('Low memory') : undefined}
              />
            )}
            <ResourceMeter
              title={t('Processor')}
              used={cpu.used}
              total={cpu.capacity}
              figure={cpuPercent(cpu.used, cores)}
            />
            {isSlowService(active.data.responsiveness) && (
              <p className="m-0 text-control text-need" role="status">
                {t('Ramu is slow to respond')}
              </p>
            )}
            <WaitingWork hostId={active.id} waits={hostWaits(active.data)} tasks={tasks} />
            <div className="flex flex-col">
              <div className="mb-0.5 flex h-7 items-center gap-1.5">
                <h3 className="m-0 flex-1 text-caption font-semibold text-(--text-3)">{t('Threads')}</h3>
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
                <span className="min-w-0 flex-1 truncate text-control text-(--text-2)">{t('Ramu')}</span>
                <Figures bytes={totals.rawRamuBytes} cpu={totals.ramuCpu} cores={cores} />
                {/* Holds the Stop column's width, so Ramu's figures line up with the threads' above. */}
                <span className="w-[58px] flex-none" />
              </div>
              {(others.bytes >= MB || cpu.other >= cores) && (
                <div className="flex h-9 items-center gap-2 pr-1.5 pl-2">
                  <span className="w-4 flex-none" />
                  <span className="min-w-0 flex-1 truncate text-control text-(--text-2)">{t('Other apps')}</span>
                  <Figures bytes={others.bytes} cpu={cpu.other} cores={cores} />
                  <span className="w-[58px] flex-none" />
                </div>
              )}
            </div>
          </div>
          <div className="flex min-h-0 min-w-0 flex-col overflow-y-auto overscroll-contain px-6 py-4 @max-[860px]:overflow-visible">
            <StorageSection hostId={active.id} focus={asked.hostId === active.id ? asked.count : 0} />
          </div>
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
