import { useEffect, useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ChevronRight, MessageSquare, Square } from '../icons'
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
  type HostRoom,
  type ResourceItem,
  type ResourceSnapshot,
  type ThreadActivity,
  type ThreadResources,
} from '@ramu/shared/resources'
import { roomAction, roomActionLabel, waitDuration } from '@ramu/shared/chat/threadStatus'
import { shortHostName } from '@ramu/shared/hostLabel'
import type { ThreadLeftover, ThreadServer } from '@ramu/shared/servers'
import { stopIdleThreads } from '@ramu/shared/chat/threadActions'
import { failed } from '../runtime/feedback'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { canWriteHost } from '../runtime/viewerAccess'
import { control, font, radius, space, useTheme } from '../theme'
import { DeviceIcon } from './DeviceIcon'
import { Button, IconButton, Segmented, T, tap } from './ui'
import { Chips, Group } from './NeedsYouParts'
import { useOpenThread } from './paneContext'
import { StatusGlyph } from './StatusGlyph'
import { HostStorage } from './WorkHosts'
import type { StatusKind } from '@ramu/shared/tokens'

type Invoke = (hostId: string, method: string, ...args: unknown[]) => Promise<unknown>
const POLL_MS = 5000

/**
 * Figures for each online owner host, read only while the Resources sheet is open. The host being browsed comes first;
 * the others stay, since what a machine holds matters whichever host's threads are on screen.
 */
function useSnapshots(host: string | null, refreshKey = 0, onRefreshed?: () => void) {
  const store = useStore()
  const ids = store.computers
    .filter((pc) => pc.status === 'online' && pc.access !== 'viewer')
    .map((pc) => pc.id)
    .sort((a, b) => Number(b === host) - Number(a === host))
  const viewerOnly = !ids.length && store.computers.some((pc) => pc.status === 'online' && pc.access === 'viewer')
  const key = ids.join(',')
  const [snapshots, setSnapshots] = useState<Record<string, ResourceSnapshot>>({})
  const [servers, setServers] = useState<Record<string, ThreadServer[]>>({})
  const [round, setRound] = useState(0)
  useEffect(() => {
    // A read a busy host has not answered by the next poll is left to finish rather than asked for again.
    const reading = new Set<string>()
    const once = (name: string, work: () => Promise<unknown>) => {
      if (reading.has(name)) return Promise.resolve()
      reading.add(name)
      return work().finally(() => reading.delete(name))
    }
    const read = () => {
      const list = key ? key.split(',') : []
      const pending: Promise<unknown>[] = []
      for (const id of list)
        pending.push(
          once(`snapshot:${id}`, () =>
            store
              .invoke(id, 'resources.snapshot')
              .then((snapshot) => setSnapshots((current) => ({ ...current, [id]: snapshot })))
              .catch(() => setSnapshots(({ [id]: _gone, ...rest }) => rest)),
          ),
        )
      for (const id of list)
        pending.push(
          once(`servers:${id}`, () =>
            store
              .invoke(id, 'servers.list')
              .then((list) => setServers((current) => ({ ...current, [id]: list })))
              .catch(() => setServers(({ [id]: _gone, ...rest }) => rest)),
          ),
        )
      return Promise.all(pending)
    }
    void read().finally(() => onRefreshed?.())
    const timer = setInterval(() => void read(), POLL_MS)
    return () => clearInterval(timer)
  }, [key, round, refreshKey, store.invoke]) // eslint-disable-line react-hooks/exhaustive-deps -- `invoke` is the only part of the store read here
  return {
    hosts: ids.length,
    viewerOnly,
    /** Reads again now, so a row that was just stopped leaves without waiting for the next poll. */
    refresh: () => setRound((value) => value + 1),
    snapshots: ids.flatMap((id) => (snapshots[id] ? [{ id, data: snapshots[id], servers: servers[id] ?? [] }] : [])),
  }
}

const share = (part: number, whole: number) => `${whole > 0 ? Math.min(100, (part / whole) * 100) : 0}%` as const

interface Part {
  key: string
  label: string
  value: number
  text: string
  color: string
}

/** A reading of the host: what it is, the headline figure, a thin bar of coloured parts and one legend line. */
function Meter({
  title,
  headline,
  detail,
  warning,
  note,
  total,
  parts,
}: {
  title: string
  headline: string
  detail?: string
  warning?: string
  note?: string
  total: number
  parts: Part[]
}) {
  const { c } = useTheme()
  return (
    <View style={{ gap: space.xs }}>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={[
          [title, headline, detail].filter(Boolean).join(' '),
          ...(warning ? [warning] : []),
          ...parts.map((part) => `${part.label} ${part.text}`),
        ].join(', ')}
        style={{ gap: space.xs }}
      >
        {/* The figures keep their line; a long or translated title and warning wrap beside them instead. */}
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.s }}>
          <T size={font.caption} weight="500" tone="text2" style={{ flexShrink: 1 }}>
            {title}
          </T>
          {warning ? (
            <T size={font.caption} weight="600" tone="need" style={{ flexShrink: 1 }}>
              {warning}
            </T>
          ) : null}
          <View style={{ flex: 1 }} />
          <T size={font.control} weight="600" style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}>
            {headline}
          </T>
          {detail ? (
            <T size={font.caption} tone="text2" style={{ flexShrink: 0, fontVariant: ['tabular-nums'] }}>
              {detail}
            </T>
          ) : null}
        </View>
        <View
          style={{
            flexDirection: 'row',
            gap: 2,
            height: 6,
            borderRadius: 3,
            overflow: 'hidden',
            backgroundColor: c.fill,
          }}
        >
          {parts
            .filter((part) => part.key !== 'free' && part.value > 0)
            .map((part) => (
              <View
                key={part.key}
                style={{ width: share(part.value, total), minWidth: 3, backgroundColor: part.color }}
              />
            ))}
        </View>
      </View>
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m, rowGap: 1 }}
      >
        {parts.map((part) => (
          <View
            key={part.key}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, opacity: part.value > 0 ? 1 : 0.5 }}
          >
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 4,
                backgroundColor: part.key === 'free' ? 'transparent' : part.color,
                borderWidth: part.key === 'free' ? 1 : 0,
                borderColor: c.text3,
              }}
            />
            <T size={font.caption} tone="text2">
              {part.label}
            </T>
            <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
              {part.text}
            </T>
          </View>
        ))}
      </View>
      {note ? (
        <T size={font.caption} tone="text2">
          {note}
        </T>
      ) : null}
    </View>
  )
}

/** The host's memory and CPU: Ramu's threads in the accent, Ramu itself deeper violet, other apps neutral. */
function HostMeters({ data }: { data: ResourceSnapshot }) {
  const { c } = useTheme()
  const say = useSay()
  const cores = Math.max(1, data.cores ?? 1)
  const totals = ramuTotalUsage(data)
  const cpu = cpuBreakdown(totals.threadCpu, totals.ramuCpu, data.hostCpu, cores)
  const memory = data.memory
  const split = memory ? memoryBreakdown(memory, totals.rawThreadBytes, totals.rawRamuBytes) : null
  const low = memory ? isLowMemory(memory) : false
  return (
    <View style={{ gap: space.m }}>
      {memory && split ? (
        <Meter
          title={say('Memory')}
          headline={memorySize(memory.totalBytes - memory.availableBytes)}
          detail={say('of {0}', { 0: memorySize(memory.totalBytes) })}
          warning={low ? say('Low memory') : undefined}
          total={memory.totalBytes}
          parts={[
            {
              key: 'threads',
              label: say('Threads'),
              value: split.threads,
              text: memorySize(split.threads),
              color: c.accent,
            },
            { key: 'ramu', label: say('Ramu'), value: split.ramu, text: memorySize(split.ramu), color: c.primary },
            {
              key: 'other',
              label: say('Other apps'),
              value: split.other,
              text: memorySize(split.other),
              color: low ? c.need : c.text3,
            },
            { key: 'free', label: say('Available'), value: split.free, text: memorySize(split.free), color: c.fill },
          ]}
        />
      ) : null}
      <Meter
        title={say('CPU')}
        headline={cpuPercent(cpu.used, cores)}
        detail={cores === 1 ? say('of 1 core') : say('of {0} cores', { 0: cores })}
        total={cpu.capacity}
        parts={[
          {
            key: 'threads',
            label: say('Threads'),
            value: cpu.threads,
            text: cpuPercent(cpu.threads, cores),
            color: c.accent,
          },
          { key: 'ramu', label: say('Ramu'), value: cpu.ramu, text: cpuPercent(cpu.ramu, cores), color: c.primary },
          {
            key: 'other',
            label: say('Other apps'),
            value: cpu.other,
            text: cpuPercent(cpu.other, cores),
            color: c.text3,
          },
          { key: 'free', label: say('Idle'), value: cpu.idle, text: cpuPercent(cpu.idle, cores), color: c.fill },
        ]}
      />
      {data.responsiveness ? <ServiceLine value={data.responsiveness} /> : null}
    </View>
  )
}

/** How promptly the host's service has answered over the last minute; a pause there keeps every device waiting. */
function ServiceLine({ value }: { value: NonNullable<ResourceSnapshot['responsiveness']> }) {
  const say = useSay()
  const figures = say('p99 {0} ms · busiest pause {1} ms', { 0: Math.round(value.p99Ms), 1: Math.round(value.maxMs) })
  return (
    <View
      accessible
      accessibilityLabel={`${say('Service responsiveness')}, ${figures}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}
    >
      {/* Both size from their words, so neither collapses to a column of letters at large text. */}
      <T size={font.caption} weight="600" tone="text2" style={{ flexGrow: 1, flexShrink: 1 }}>
        {say('Service responsiveness')}
      </T>
      <T
        size={font.caption}
        tone={value.maxMs >= NOTICEABLE_PAUSE_MS ? 'need' : 'text2'}
        style={{ flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] }}
      >
        {figures}
      </T>
    </View>
  )
}

/**
 * The person keeps pushing past their own limit with Start now on a calm host: Automatic would allow as many now and
 * rises while the host stays calm. Opens the setting rather than changing it, and is not offered again once dismissed.
 */
function AutomaticTip({
  hostId,
  automatic,
  onDismissed,
}: {
  hostId: string
  automatic: number
  onDismissed: () => void
}) {
  const say = useSay()
  const store = useStore()
  const router = useRouter()
  return (
    <View style={{ gap: space.xs }}>
      <T size={font.caption} tone="text2">
        {say(
          'You keep using Start now while this host has room. Automatic would run {0} now and more while the host stays calm.',
          { 0: automatic },
        )}
      </T>
      <View style={{ flexDirection: 'row', gap: space.s }}>
        <Button
          kind="secondary"
          size="sm"
          title={say('Open settings')}
          onPress={() => {
            tap()
            router.push({
              pathname: '/settings/[section]',
              params: { section: 'system', target: 'Agents running at once' },
            })
          }}
        />
        <Button
          kind="secondary"
          size="sm"
          title={say('Dismiss')}
          onPress={() => {
            tap()
            void store.invoke(hostId, 'resources.dismissAutomaticTip').then(onDismissed, failed)
          }}
        />
      </View>
    </View>
  )
}

/**
 * Room for agents: agents and test devices count one each, heavy commands and dev servers half, against the host's
 * limit, followed by who waits in line for room with why and Start now.
 */
function RoomMeter({
  hostId,
  room,
  canAct,
  onStarted,
}: {
  hostId: string
  room: HostRoom
  canAct: boolean
  onStarted: () => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const [startingId, setStartingId] = useState<string | null>(null)
  const breakdown = roomBreakdown(room)
  const summary = roomSummary(room)
  return (
    <View style={{ gap: space.s }}>
      <Meter
        title={say('Room for agents')}
        headline={say(summary.headline, summary.values)}
        warning={room.waiting.length ? say('{0} waiting', { 0: room.waiting.length }) : undefined}
        note={say(summary.note)}
        total={breakdown.total}
        parts={[
          {
            key: 'agents',
            label: say('Agents'),
            value: breakdown.agents,
            text: String(breakdown.agents),
            color: c.accent,
          },
          {
            key: 'devices',
            label: say('Test devices'),
            value: breakdown.devices,
            text: String(breakdown.devices),
            color: c.primary,
          },
          {
            key: 'heavy',
            label: say('Builds and tests'),
            value: breakdown.heavy,
            text: String(breakdown.heavy),
            color: c.need,
          },
          {
            key: 'servers',
            label: say('Dev servers'),
            value: breakdown.servers,
            text: String(breakdown.servers),
            color: c.text3,
          },
        ]}
      />
      {roomLines(room).map((line) => (
        <T key={line.key} size={font.caption} tone="text2">
          {say(line.text, roomLineValues(line, say))}
        </T>
      ))}
      {room.suggestAutomatic && canAct ? (
        <AutomaticTip hostId={hostId} automatic={room.suggestAutomatic.automatic} onDismissed={onStarted} />
      ) : null}
      {room.apps && room.apps.running + room.apps.waiting > 0 ? (
        <T size={font.caption} tone="text2">
          {room.apps.waiting
            ? say('Apps and browsers: {0} of {1} open · {2} waiting', {
                0: room.apps.running,
                1: room.apps.limit,
                2: room.apps.waiting,
              })
            : say('Apps and browsers: {0} of {1} open', { 0: room.apps.running, 1: room.apps.limit })}
        </T>
      ) : null}
      {room.unheld?.length ? (
        <T size={font.caption} tone="text2">
          {say('{0} commands aren’t held: builds and tests they start run at once.', { 0: room.unheld.join(', ') })}
        </T>
      ) : null}
      {room.paused?.length ? (
        <View style={{ gap: space.xs }}>
          {room.paused.map((entry) => (
            <View
              key={entry.taskId}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
            >
              <StatusGlyph status="idle" size={10} label={null} />
              <View style={{ flex: 1 }}>
                <T size={font.control} numberOfLines={1}>
                  {entry.title}
                </T>
                <T size={font.caption} tone="text2" numberOfLines={1}>
                  {say(PAUSED_REASONS[entry.why])}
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
      {room.waiting.length ? (
        <View style={{ gap: space.xs }}>
          {room.waiting.slice(0, 5).map((entry) => {
            const chat = store.chats.find(
              (candidate) => candidate.computerId === hostId && candidate.taskId === entry.taskId,
            )
            const action = roomAction(chat) ?? 'start'
            const label = say(roomActionLabel(action))
            const busy = startingId === entry.taskId
            return (
              <View
                key={entry.taskId}
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: 32 }}
              >
                <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
                  {entry.position}.
                </T>
                <StatusGlyph status="idle" size={10} label={null} />
                <View style={{ flex: 1 }}>
                  <T size={font.control} numberOfLines={1}>
                    {entry.title}
                  </T>
                  <T size={font.caption} tone="text2" numberOfLines={1}>
                    {say(ROOM_WAIT_REASONS[entry.why])}
                    {waitDuration(entry.since) ? ` · ${waitDuration(entry.since)}` : ''}
                  </T>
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
  const say = useSay()
  return (
    <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
      {/* Even-width digits, so the column lines up down the list and holds still as the figures refresh. */}
      <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
        {memorySize(bytes)}
      </T>
      <T size={font.caption} tone={busy ? 'need' : 'text2'} style={{ fontVariant: ['tabular-nums'] }}>
        {say('{0} CPU', { 0: cpuPercent(cpu, cores) })}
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
        <T size={font.control} numberOfLines={1}>
          {title}
        </T>
        {detail ? (
          <T size={font.caption} tone={warn ? 'need' : 'text2'} numberOfLines={1}>
            {detail}
          </T>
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
  const [open, setOpen] = useState(false)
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
    run(invoke(hostId, 'servers.stop', server.taskId, server.pid, server.port))
  const confirmStopServer = (server: ThreadServer) => {
    const address = `localhost:${server.port}`
    confirmStop(say('Stop {0}?', { 0: address }), say('Stop {0}', { 0: address }), () => void stopServer(server))
  }
  const confirmStopDaemons = () =>
    confirmStop(say('Stop build daemons?'), daemonNames.join(', '), () => void Promise.all(daemons.map(stopServer)))
  const facts = [
    say(ACTIVITY_TEXT[activity]),
    ...(busy ? [say('Busy')] : []),
    ...(servers.length ? [servers.length === 1 ? say('1 server') : say('{0} servers', { 0: servers.length })] : []),
    ...(daemons.length ? [say('{0} build daemons', { 0: daemons.length })] : []),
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
            paddingLeft: space.m,
            paddingRight: space.xs,
            paddingVertical: space.s + 2,
            backgroundColor: pressed ? c.pressed : 'transparent',
          })}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <T size={font.control} weight="500" numberOfLines={1}>
              {title}
            </T>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <StatusGlyph status={ACTIVITY_STATUS[activity]} size={10} label={null} />
              <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
                {facts.join(' · ')}
              </T>
              <ChevronRight size={12} color={c.text3} style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }} />
            </View>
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
              icon={MessageSquare}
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
              detail={daemonNames.join(', ')}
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
    const timer = setInterval(() => void read(), POLL_MS)
    return () => {
      live = false
      clearInterval(timer)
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
          <T size={font.control} numberOfLines={1}>
            {name}
          </T>
          <T size={font.caption} tone="text2" numberOfLines={1}>
            {[
              say('Left running'),
              title ?? say('Its thread is gone'),
              entry.rssBytes ? memorySize(entry.rssBytes) : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </T>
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
        stopping
          ? say('Stopping…')
          : say('Stop {0} idle agents · {1}', { 0: idle.taskIds.length, 1: memorySize(idle.bytes) })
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
 * The desktop's Resources panel on the phone: a host switcher when several are connected, Ramu's total, the host's
 * memory, CPU and room for agents, then what each thread holds, heaviest first, and Ramu's own share last.
 */
export function HostResources({
  host,
  refreshKey = 0,
  onRefreshed,
  onClose,
}: {
  host: string | null
  refreshKey?: number
  onRefreshed?: () => void
  onClose?: () => void
}) {
  const say = useSay()
  const store = useStore()
  const { c } = useTheme()
  const openThread = useOpenThread()
  const { hosts, viewerOnly, snapshots, refresh } = useSnapshots(host, refreshKey, onRefreshed)
  const [selected, setSelected] = useState('')
  if (!snapshots.length) {
    return (
      <T tone="text2" style={{ paddingHorizontal: space.l, paddingVertical: space.l }}>
        {hosts
          ? say('Reading resources…')
          : viewerOnly
            ? say('This device is view-only. Host resources require full access.')
            : say('Host is offline')}
      </T>
    )
  }
  const active = snapshots.find((entry) => entry.id === selected) ?? snapshots[0]!
  const { id, data, servers } = active
  const computer = store.computers.find((pc) => pc.id === id)
  const canAct = canWriteHost(computer)
  const cores = Math.max(1, data.cores ?? 1)
  const totals = ramuTotalUsage(data)
  const options = snapshots.map((entry) => ({
    key: entry.id,
    label: shortHostName(store.computers.find((pc) => pc.id === entry.id)?.name ?? '') || say('This host'),
    count: entry.data.threads.length || undefined,
  }))
  const onOpenThread = (chatId: string) => {
    onClose?.()
    openThread(chatId)
  }
  return (
    <View style={{ paddingBottom: space.l }}>
      {snapshots.length > 1 ? (
        snapshots.length <= 3 ? (
          <View style={{ paddingHorizontal: space.l, paddingBottom: space.m }}>
            <Segmented small value={active.id} onChange={setSelected} options={options} />
          </View>
        ) : (
          <Chips value={active.id} onChange={setSelected} options={options} />
        )
      ) : (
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
      )}
      <View style={{ paddingHorizontal: space.l, gap: space.m }}>
        <View
          accessible
          accessibilityRole="summary"
          style={{
            paddingHorizontal: space.m,
            paddingVertical: space.s + 2,
            borderRadius: radius.row,
            backgroundColor: c.fill,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.m,
          }}
        >
          <View style={{ flex: 1 }}>
            <T size={font.control} weight="600">
              {say('Ramu total')}
            </T>
            <T size={font.caption} tone="text2" numberOfLines={1}>
              {say('Threads {0} · App & service {1}', {
                0: memorySize(totals.threadBytes),
                1: memorySize(totals.ramuBytes),
              })}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
            <T size={font.control} weight="600" style={{ fontVariant: ['tabular-nums'] }}>
              {memorySize(totals.totalBytes)}
            </T>
            <T size={font.caption} tone="text2" style={{ fontVariant: ['tabular-nums'] }}>
              {say('{0} CPU', { 0: cpuPercent(totals.totalCpu, cores) })}
            </T>
          </View>
        </View>
        <HostMeters data={data} />
        {data.room ? <RoomMeter hostId={id} room={data.room} canAct={canAct} onStarted={refresh} /> : null}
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
          {data.threads.length ? `${say('Running in threads')} · ${data.threads.length}` : say('Running in threads')}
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
          <View style={{ flex: 1 }}>
            <T size={font.control} tone="text2">
              {say('Ramu')}
            </T>
            <T size={font.caption} tone="text2" numberOfLines={1}>
              {say('The service, the app and its browser')}
            </T>
          </View>
          <Figures bytes={totals.rawRamuBytes} cpu={totals.ramuCpu} cores={cores} />
        </View>
      </Group>
    </View>
  )
}
