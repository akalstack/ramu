import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { ChevronRight, Square, ThreadGlyph } from '../icons'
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
  hostWaits,
  waitReason,
  stopItemCall,
  stopThreadResources,
  threadActivity,
  threadServerGroups,
  isSlowService,
  waitingLine,
  type HostWaits,
  type ResourceItem,
  type ResourceSnapshot,
  type ThreadActivity,
  type ThreadResources,
} from '@ramu/shared/resources'
import { repeat } from '@ramu/shared/repeat'
import { pausedReason, roomAction, roomActionLabel, waitDuration } from '@ramu/shared/chat/threadStatus'
import type { ThreadLeftover, ThreadServer } from '@ramu/shared/servers'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { failed } from '../runtime/feedback'
import { plainErrorText } from '../runtime/plainError'
import { showError } from '../runtime/toast'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { canWriteHost } from '../runtime/viewerAccess'
import { control, font, space, useTheme } from '../theme'
import { CutText } from './CutText'
import { DeviceIcon } from './DeviceIcon'
import { Button, IconButton, T, tap } from './ui'
import { Group } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { StatusGlyph } from './StatusGlyph'
import { HostStorage } from './WorkHosts'
import type { StatusKind } from '@ramu/shared/tokens'
import { useKeptState } from '../runtime/keptState'
import { OfflineNote } from './HostUnreachable'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const POLL_MS = 5000
const MB = 1024 * 1024

/** Figures for the host on screen, read only while the Resources page is open. */
function useSnapshot(hostId: string, refreshKey = 0, onRefreshed?: () => void) {
  const store = useStore()
  const computer = store.computers.find((pc) => pc.id === hostId)
  const viewerOnly = computer?.status === 'online' && computer.access === 'viewer'
  const readable = computer?.status === 'online' && !viewerOnly
  const [snapshot, setSnapshot] = useState<ResourceSnapshot | null>(null)
  const [servers, setServers] = useState<ThreadServer[] | null>(null)
  const [round, setRound] = useState(0)
  useEffect(() => {
    // A read a busy host has not answered by the next poll is left to finish rather than asked for again.
    const reading = new Set<string>()
    const once = (name: string, work: () => Promise<unknown>) => {
      if (reading.has(name)) return Promise.resolve()
      reading.add(name)
      return work().finally(() => reading.delete(name))
    }
    const read = () =>
      readable
        ? Promise.all([
            once('snapshot', () =>
              store
                .invoke(hostId, 'resources.snapshot')
                .then(setSnapshot)
                .catch(() => setSnapshot(null)),
            ),
            once('servers', () =>
              store
                .invoke(hostId, 'servers.list')
                .then(setServers)
                .catch(() => setServers(null)),
            ),
          ])
        : Promise.resolve()
    void read().finally(() => onRefreshed?.())
    return repeat(read, POLL_MS)
  }, [hostId, readable, round, refreshKey, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  return {
    computer,
    readable,
    viewerOnly,
    /** Reads again now, so a row that was just stopped leaves without waiting for the next poll. */
    refresh: () => setRound((value) => value + 1),
    data: readable ? snapshot : null,
    servers: servers ?? [],
  }
}

/** A reading of the host: its name, how much is in use, and a bar. */
function Meter({
  title,
  figure,
  warning,
  share,
}: {
  title: string
  figure: string
  warning?: string
  /** 0 to 1. */
  share: number
}) {
  const { c } = useTheme()
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={[`${title} ${figure}`, ...(warning ? [warning] : [])].join(', ')}
      style={{ gap: space.xs }}
    >
      {/* The figure keeps its line; a long or translated title and warning wrap beside it instead. */}
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
        <T size={font.control} weight="500" style={{ flexShrink: 1 }}>
          {title}
        </T>
        {warning ? (
          <T size={font.caption} weight="600" tone="need" style={{ flexShrink: 1 }}>
            {warning}
          </T>
        ) : null}
        <View style={{ flex: 1 }} />
        <T size={font.control} style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}>
          {figure}
        </T>
      </View>
      <View style={{ height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: c.fill }}>
        <View
          style={{
            width: `${Math.max(0, Math.min(1, share)) * 100}%`,
            height: '100%',
            backgroundColor: warning ? c.need : c.accent,
          }}
        />
      </View>
    </View>
  )
}

/** Whether the host is short of memory or processor, and a line when its service itself answers late. */
function HostMeters({ data }: { data: ResourceSnapshot }) {
  const say = useSay()
  const cores = Math.max(1, data.cores ?? 1)
  const totals = ramuTotalUsage(data)
  const cpu = cpuBreakdown(totals.threadCpu, totals.ramuCpu, data.hostCpu, cores)
  const memory = data.memory
  const used = memory ? memory.totalBytes - memory.availableBytes : 0
  return (
    <View style={{ gap: space.m }}>
      {memory ? (
        <Meter
          title={say('Memory')}
          figure={say('{0} of {1}', { 0: memorySize(used), 1: memorySize(memory.totalBytes) })}
          warning={isLowMemory(memory) ? say('Low memory') : undefined}
          share={used / memory.totalBytes}
        />
      ) : null}
      <Meter title={say('Processor')} figure={cpuPercent(cpu.used, cores)} share={cpu.used / cpu.capacity} />
      {isSlowService(data.responsiveness) ? <T tone="need">{say('Ramu is slow to respond')}</T> : null}
    </View>
  )
}

/**
 * One line saying that work waits and why, or that commands stand still; it opens to each of them with Start now.
 * Nothing while nothing waits.
 */
function WaitingWork({
  hostId,
  waits,
  canAct,
  onStarted,
}: {
  hostId: string
  waits?: HostWaits
  canAct: boolean
  onStarted: () => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const [startingId, setStartingId] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const line = waits && waitingLine(waits)
  if (!line) return null
  return (
    <View style={{ gap: space.s }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => {
          tap()
          setOpen((value) => !value)
        }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 44 }}
      >
        <StatusGlyph status="idle" size={10} label={null} />
        <T size={font.control} style={{ flex: 1 }}>
          {`${say(line.count.text, line.count.values)} · ${say(line.why)}`}
        </T>
        <ChevronRight size={12} color={c.text3} style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
      </Pressable>
      {open && waits.paused?.length ? (
        <View style={{ gap: space.xs }}>
          {waits.paused.map((entry) => (
            <View
              key={entry.taskId}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
            >
              <View style={{ flex: 1 }}>
                <CutText size={font.control}>{entry.title}</CutText>
                <T size={font.caption} tone="text2" numberOfLines={1}>
                  {say(pausedReason(entry).text, pausedReason(entry).values)}
                </T>
              </View>
              {canAct ? (
                <Button
                  kind="secondary"
                  size="sm"
                  title={say('Resume now')}
                  accessibilityLabel={`${say('Resume now')}, ${entry.title}`}
                  busy={startingId === entry.taskId}
                  onPress={() => {
                    tap()
                    setStartingId(entry.taskId)
                    void store
                      .invoke(hostId, 'threads.startNow', entry.taskId)
                      .then(onStarted, failed)
                      .finally(() => setStartingId(null))
                  }}
                />
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {open && waits.waiting.length ? (
        <View style={{ gap: space.xs }}>
          {waits.waiting.map((entry) => {
            const chat = store.chats.find(
              (candidate) => candidate.computerId === hostId && candidate.taskId === entry.taskId,
            )
            const reason = waitReason(entry)
            const action = roomAction(chat) ?? 'start'
            const label = say(roomActionLabel(action))
            const busy = startingId === entry.taskId
            return (
              <View
                key={entry.taskId}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
              >
                <View style={{ flex: 1 }}>
                  <CutText size={font.control}>{entry.title}</CutText>
                  <CutText size={font.caption} tone="text2">
                    {say(reason.text, reason.values)}
                    {waitDuration(entry.since) ? ` · ${waitDuration(entry.since)}` : ''}
                  </CutText>
                </View>
                {canAct ? (
                  <Button
                    kind="secondary"
                    size="sm"
                    title={label}
                    accessibilityLabel={`${label}, ${entry.title}`}
                    busy={busy}
                    onPress={() => {
                      tap()
                      setStartingId(entry.taskId)
                      void store
                        .invoke(hostId, 'threads.startNow', entry.taskId)
                        .then(onStarted, failed)
                        .finally(() => setStartingId(null))
                    }}
                  />
                ) : null}
              </View>
            )
          })}
        </View>
      ) : null}
    </View>
  )
}

/** Memory over CPU, right-aligned on the bars' scale, as every row in the sheet shows them. */
function Figures({ bytes, cpu, cores, busy }: { bytes: number; cpu: number; cores: number; busy?: boolean }) {
  return (
    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
      {/* Even-width digits, so the column lines up down the list and holds still as the figures refresh. */}
      <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
        {memorySize(bytes)}
      </T>
      <T size={font.caption} tone={busy ? 'need' : 'text2'} style={{ fontVariant: ['tabular-nums'] }}>
        {cpuPercent(cpu, cores)}
      </T>
    </View>
  )
}

/** One line under an opened thread: what it is, a second line when there is one, and a small Stop. */
function DetailLine({
  title,
  detail,
  warn,
  stopLabel,
  onStop,
}: {
  title: string
  detail?: string
  warn?: boolean
  stopLabel?: string
  onStop?: () => void
}) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 36 }}>
      <View style={{ flex: 1 }}>
        <CutText size={font.control}>{title}</CutText>
        {detail ? (
          <CutText size={font.caption} tone={warn ? 'need' : 'text2'}>
            {detail}
          </CutText>
        ) : null}
      </View>
      {onStop && stopLabel ? (
        <IconButton icon={Square} size={30} tone="text2" label={stopLabel} onPress={onStop} />
      ) : null}
    </View>
  )
}

const ACTIVITY_STATUS: Record<ThreadActivity, StatusKind> = {
  working: 'running',
  'left-running': 'needs-you',
  idle: 'idle',
}

const ACTIVITY_TEXT = { working: 'Working', idle: 'Idle', 'left-running': 'Left running' } as const

/**
 * A thread and what it holds, heaviest first as the host lists them. Tapping the row opens what it runs underneath, as
 * on the desktop; the square ends all of it after confirming, respecting the host's access level.
 */
function ThreadRow({
  hostId,
  thread,
  divider,
  cores,
  servers: all,
  canAct,
  onStopped,
  onOpenThread,
}: {
  hostId: string
  thread: ThreadResources
  divider: boolean
  cores: number
  servers: ThreadServer[]
  canAct: boolean
  onStopped: () => void
  onOpenThread: (chatId: string) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const invoke = store.invoke as unknown as Invoke
  // Kept: a poll that fails takes every row away until the next one.
  const [open, setOpen] = useKeptState(`resources:${hostId}:${thread.taskId}`, false)
  const [stopping, setStopping] = useState(false)
  const chat = store.chats.find((entry) => entry.computerId === hostId && entry.taskId === thread.taskId)
  const activity = threadActivity(chat, thread)
  const busy = isBusy(thread)
  const name = resourceThreadName(chat?.title, thread)
  const title = name.copy ? say(name.text) : name.text
  const { servers, daemons, daemonNames } = threadServerGroups(all)
  const run = (work: Promise<unknown>) => work.then(onStopped, failed)
  const confirmStop = (heading: string, message: string, onConfirm: () => void) =>
    Alert.alert(heading, message, [
      { text: say('Cancel'), style: 'cancel' },
      { text: say('Stop'), style: 'destructive', onPress: onConfirm },
    ])
  const stopAll = () => {
    setStopping(true)
    void run(stopThreadResources(invoke, hostId, thread)).finally(() => setStopping(false))
  }
  const stop = () =>
    confirmStop(say('Stop {0}?', { 0: title }), say('Stop everything {0} left running', { 0: title }), stopAll)
  const stopItem = (item: ResourceItem, label: string) => {
    confirmStop(say('Stop {0}?', { 0: label }), say('Stop {0}', { 0: label }), () => {
      const [method, ...args] = stopItemCall(thread.taskId, item)
      void run(invoke(hostId, method, ...args))
    })
  }
  const stopServer = (server: ThreadServer) =>
    invoke(hostId, 'servers.stop', server.taskId, server.pid, server.port)
      .catch((error: unknown) =>
        showError(plainErrorText(error instanceof Error ? error.message : String(error), say), { again: true }),
      )
      // Read again also after a failure: a server started anew is another process by now.
      .finally(onStopped)
  const confirmStopServer = (server: ThreadServer) => {
    const address = `localhost:${server.port}`
    confirmStop(say('Stop {0}?', { 0: address }), say('Stop {0}', { 0: address }), () => void stopServer(server))
  }
  const confirmStopDaemons = () =>
    confirmStop(
      say('Stop build daemons?'),
      daemonNames.map((name) => say(name)).join(', '),
      () => void Promise.all(daemons.map(stopServer)),
    )
  const facts = [
    say(ACTIVITY_TEXT[activity]),
    ...(servers.length ? [servers.length === 1 ? say('1 server') : say('{0} servers', { 0: servers.length })] : []),
  ]
  return (
    <View style={{ borderTopWidth: divider ? 0.5 : 0, borderTopColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: space.xs }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${title}, ${facts.join(', ')}, ${memorySize(thread.rssBytes)}, ${say('{0} CPU', { 0: cpuPercent(thread.cpu, cores) })}`}
          accessibilityHint={say('Show what {0} uses', { 0: title })}
          accessibilityState={{ expanded: open }}
          onPress={() => {
            tap()
            setOpen((value) => !value)
          }}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s,
            // The fill's room past the figures matches the name's on the left; it runs under Stop, which holds still.
            paddingLeft: space.m,
            paddingRight: space.s,
            marginRight: -space.xs,
            paddingVertical: space.s + 2,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <StatusGlyph status={ACTIVITY_STATUS[activity]} size={10} label={null} />
          <View style={{ flex: 1, gap: 2 }}>
            <T size={font.control} numberOfLines={2}>
              {title}
            </T>
            {activity === 'left-running' ? (
              <T size={font.caption} tone="need">
                {say('Left running')}
              </T>
            ) : null}
          </View>
          <Figures bytes={thread.rssBytes} cpu={thread.cpu} cores={cores} busy={busy} />
        </Pressable>
        {canAct ? (
          <IconButton
            icon={Square}
            size={36}
            tone={activity === 'left-running' ? 'need' : 'text2'}
            disabled={stopping}
            label={say('Stop everything {0} left running', { 0: title })}
            onPress={stop}
          />
        ) : null}
      </View>
      {open ? (
        <View style={{ paddingLeft: space.l + space.s, paddingRight: space.xs, paddingBottom: space.s }}>
          {chat ? (
            <Button
              kind="link"
              size="sm"
              icon={ThreadGlyph}
              title={say('Open thread')}
              onPress={() => {
                tap()
                onOpenThread(chat.id)
              }}
              style={{ minHeight: control.height.sm }}
            />
          ) : null}
          {thread.items.map((item) => {
            const label = item.kind === 'agent' ? say('Agent') : item.name
            return (
              <DetailLine
                key={item.id}
                title={label}
                detail={memorySize(item.rssBytes)}
                stopLabel={canAct ? say('Stop {0}', { 0: label }) : undefined}
                onStop={canAct ? () => stopItem(item, label) : undefined}
              />
            )
          })}
          {servers.map((server) => {
            const origin = [server.owner.kind === 'agent' ? say('Agent') : server.owner.name, server.process].join(
              ' · ',
            )
            return (
              <DetailLine
                key={`${server.pid}:${server.port}`}
                title={`localhost:${server.port}`}
                detail={server.orphaned ? `${origin} · ${say('Outlived what started it')}` : origin}
                warn={server.orphaned}
                stopLabel={canAct ? say('Stop {0}', { 0: `localhost:${server.port}` }) : undefined}
                onStop={canAct ? () => confirmStopServer(server) : undefined}
              />
            )
          })}
          {daemons.length ? (
            <DetailLine
              title={say('Build daemons')}
              detail={daemonNames.map((name) => say(name)).join(', ')}
              stopLabel={canAct ? say('Stop build daemons') : undefined}
              onStop={canAct ? confirmStopDaemons : undefined}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

/**
 * Stops the agents of every thread with no turn in progress, which hold memory between turns; each starts again with the
 * thread's next message. Servers and terminals keep running: they may be in use. One inline action beside the list's
 * heading, as on the desktop.
 */
/**
 * Apps, browsers and jobs a thread's work left running after whatever started them exited, each with Stop. A host that
 * does not report them shows nothing.
 */
function Leftovers({ hostId, canAct }: { hostId: string; canAct: boolean }) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const [leftovers, setLeftovers] = useState<ThreadLeftover[]>([])
  const [round, setRound] = useState(0)
  useEffect(() => {
    let live = true
    const read = () =>
      store.invoke(hostId, 'servers.leftovers').then(
        (list) => live && setLeftovers(list),
        () => live && setLeftovers([]),
      )
    void read()
    const stop = repeat(read, POLL_MS)
    return () => {
      live = false
      stop()
    }
  }, [hostId, round, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  return leftovers.map((entry) => {
    const title = store.chats.find((chat) => chat.computerId === hostId && chat.taskId === entry.taskId)?.title
    const name = entry.detail ? `${say(entry.name)} ${entry.detail}` : say(entry.name)
    return (
      <View
        key={entry.container ?? entry.pid}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.m,
          paddingVertical: space.s,
          paddingHorizontal: space.m,
          borderTopWidth: 0.5,
          borderTopColor: c.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <CutText size={font.control}>{name}</CutText>
          <CutText size={font.caption} tone="text2">
            {[
              say('Left running'),
              title ?? say('Its thread is gone'),
              entry.rssBytes ? memorySize(entry.rssBytes) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </CutText>
        </View>
        {canAct ? (
          <IconButton
            icon={Square}
            size={30}
            tone="text2"
            label={say('Stop {0}', { 0: name })}
            onPress={() => {
              tap()
              void (
                entry.container
                  ? store.invoke(hostId, 'servers.stopLeftover', 0, entry.container)
                  : store.invoke(hostId, 'servers.stopLeftover', entry.pid)
              ).then(() => setRound((value) => value + 1), failed)
            }}
          />
        ) : null}
      </View>
    )
  })
}

function StopIdleAgents({
  hostId,
  threads,
  canAct,
  onStopped,
}: {
  hostId: string
  threads: readonly ThreadResources[]
  canAct: boolean
  onStopped: () => void
}) {
  const say = useSay()
  const store = useStore()
  const [stopping, setStopping] = useState(false)
  const idle = idleAgents(threads)
  if (!canAct || !idle.taskIds.length) return null
  const stop = () => {
    setStopping(true)
    void stopIdleThreads(store.invoke as unknown as Invoke, hostId, idle.taskIds)
      .then(onStopped, failed)
      .finally(() => setStopping(false))
  }
  return (
    <Button
      kind="link"
      size="sm"
      title={
        stopping ? say('Stopping…') : say('Stop {0} idle · {1}', { 0: idle.taskIds.length, 1: memorySize(idle.bytes) })
      }
      accessibilityHint={say('Each starts again with its thread’s next message. Servers and terminals keep running.')}
      busy={stopping}
      onPress={() => {
        tap()
        Alert.alert(
          say('Stop {0} idle agents?', { 0: idle.taskIds.length }),
          say('Each starts again with its thread’s next message. Servers and terminals keep running.'),
          [
            { text: say('Cancel'), style: 'cancel' },
            { text: say('Stop'), style: 'destructive', onPress: stop },
          ],
        )
      }}
    />
  )
}

/**
 * The desktop's Resources page on the phone, for the one host named: whether it is short of memory, processor or disk,
 * then what uses it, threads heaviest first and Ramu and other apps last.
 */
export function HostResources({
  host: id,
  refreshKey = 0,
  onRefreshed,
  onClose,
}: {
  host: string
  refreshKey?: number
  onRefreshed?: () => void
  onClose?: () => void
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const openThread = useOpenThread()
  const { computer, readable, viewerOnly, data, servers, refresh } = useSnapshot(id, refreshKey, onRefreshed)
  if (!data) {
    return (
      <OfflineNote hostId={id} style={{ paddingHorizontal: space.l, paddingVertical: space.l }}>
        {readable
          ? say('Reading resources…')
          : viewerOnly
            ? say('This device is view-only. Host resources require full access.')
            : say('Host is offline')}
      </OfflineNote>
    )
  }
  const canAct = canWriteHost(computer)
  // With several linked hosts the header names the one shown.
  const alone = store.computers.filter((pc) => pc.status !== 'revoked').length < 2
  const cores = Math.max(1, data.cores ?? 1)
  const totals = ramuTotalUsage(data)
  const cpu = cpuBreakdown(totals.threadCpu, totals.ramuCpu, data.hostCpu, cores)
  const others = data.memory ? memoryBreakdown(data.memory, totals.rawThreadBytes, totals.rawRamuBytes).other : 0
  const onOpenThread = (chatId: string) => {
    onClose?.()
    openThread(chatId)
  }
  return (
    <View style={{ paddingBottom: space.l }}>
      {alone ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.s + 2,
            paddingHorizontal: space.l,
            paddingBottom: space.m,
          }}
        >
          <DeviceIcon os={computer?.system} name={computer?.name} size={15} />
          <T size={font.control} weight="500" tone="text2" numberOfLines={1} style={{ flex: 1 }}>
            {computer?.name || say('This host')}
          </T>
        </View>
      ) : null}
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <HostMeters data={data} />
        <WaitingWork hostId={id} waits={hostWaits(data)} canAct={canAct} onStarted={refresh} />
        <HostStorage hostId={id} canAct={canAct} refreshKey={refreshKey} />
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: space.s,
          paddingHorizontal: space.l,
          paddingTop: space.l,
          paddingBottom: space.s,
        }}
      >
        <T size={font.caption} weight="600" tone="text2" accessibilityRole="header" style={{ flex: 1 }}>
          {say('Threads')}
        </T>
        <StopIdleAgents hostId={id} threads={data.threads} canAct={canAct} onStopped={refresh} />
      </View>
      <Group>
        {data.threads.map((thread, index) => (
          <ThreadRow
            key={thread.taskId}
            hostId={id}
            thread={thread}
            divider={index > 0}
            cores={cores}
            servers={servers.filter((server) => server.taskId === thread.taskId)}
            canAct={canAct}
            onStopped={refresh}
            onOpenThread={onOpenThread}
          />
        ))}
        {!data.threads.length ? (
          <T size={font.caption} tone="text2" style={{ padding: space.m }}>
            {say('No thread is running anything')}
          </T>
        ) : null}
        <Leftovers hostId={id} canAct={canAct} />
        <View
          accessible
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
            paddingVertical: space.s + 2,
            paddingLeft: space.m,
            // Lines its figures up with the threads' above, which leave room for their Stop.
            paddingRight: space.xs * 2 + 36,
            borderTopWidth: data.threads.length ? 0.5 : 0,
            borderTopColor: c.line,
          }}
        >
          <T size={font.control} tone="text2" style={{ flex: 1 }}>
            {say('Ramu')}
          </T>
          <Figures bytes={totals.rawRamuBytes} cpu={totals.ramuCpu} cores={cores} />
        </View>
        {others >= MB || cpu.other >= cores ? (
          <View
            accessible
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: space.m,
              paddingVertical: space.s + 2,
              paddingLeft: space.m,
              paddingRight: space.xs * 2 + 36,
              borderTopWidth: 0.5,
              borderTopColor: c.line,
            }}
          >
            <T size={font.control} tone="text2" style={{ flex: 1 }}>
              {say('Other apps')}
            </T>
            <Figures bytes={others} cpu={cpu.other} cores={cores} />
          </View>
        ) : null}
      </Group>
    </View>
  )
}
