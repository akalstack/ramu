import { LoadingLine } from './LoadingLine'
import { plainErrorText } from '../runtime/plainError'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Alert, View } from 'react-native'
import type { BackgroundTerminalInfo } from '@ramu/shared/api'
import {
  backgroundCommands,
  commandAwaited,
  commandState,
  commandStatus,
  terminalLog,
  type BackgroundCommand,
} from '@ramu/shared/chat/backgroundCommands'
import { translate } from '@ramu/shared/i18n'
import { TerminalOutputBuffer, unseenOutput, type TerminalChunk } from '@ramu/shared/workspace/terminalOutput'
import type { Chat } from '../runtime/types'
import { useLatestStore, useStoreFields, useStoreValue } from '../runtime/store'
import { useOpenTerminalLink } from '../runtime/openFile'
import { providerCommands } from '../runtime/threadActivity'
import { CommandSheet } from './CommandSheet'
import { HelperTime } from './Helpers'
import { font, space } from '../theme'
import { Button, Card, Divider, Sheet, T } from './ui'
import { ActivityItem, ACTIVITY_ITEM_DIVIDER } from './ActivitySheets'
import { helperActions } from '@ramu/shared/chat/helperPresentation'
import { canWriteHost } from '../runtime/viewerAccess'
import { LogAction, LogBody, type LogTab } from './ToolLog'
import { ActivityPill } from './ActivityPill'
import { SquareTerminal } from '../icons'
import { StatusGlyph } from './StatusGlyph'

type Status = 'loading' | 'ready' | 'offline' | 'error'
type Inspection = BackgroundTerminalInfo & { output: string }
const MAX_OUTPUT = 64_000
/** How long a first sheet takes to go before iOS can present the next one. */
const NEXT_SHEET_MS = 300
/** The least time between two draws of a command's output, so one that prints fast does not hold up the phone. */
const DRAW_MS = 250
/** A command short enough for a pill: its first line, clipped. */
const clipCommand = (command: string) => {
  const line = command.trim().split('\n')[0] ?? ''
  return line.length > 28 ? `${line.slice(0, 27)}…` : line
}
const live = (command: BackgroundTerminalInfo) => command.state === 'running' || command.state === 'stopping'

/**
 * The thread's background commands as one list, whoever runs them, and each one's output, command, state and Stop.
 * This surface never opens, writes to or closes a shell.
 */
export function BackgroundTerminals({
  chat,
  open,
  onOpen,
  onClose,
}: {
  chat: Chat
  open: boolean
  onOpen(): void
  onClose(): void
}) {
  // Always mounted under an open thread, so it draws from what it shows only; a tap reads the store as it is then.
  const store = useStoreFields((s) => ({ language: s.language, computers: s.computers }))
  const latest = useLatestStore()
  // A command opens in a sheet of its own. It stays open once the command ends and leaves the list, so its last output
  // can still be read there.
  const [command, setCommand] = useState<{ id: string; name: string } | null>(null)
  const [commandOpen, setCommandOpen] = useState(false)
  const hostId = chat.computerId,
    taskId = chat.taskId,
    scope = `${hostId}:${taskId}`
  const openTerminalLink = useOpenTerminalLink(hostId, taskId)
  const online = useStoreValue((s) => s.isOnline(hostId))
  const t = (text: string, params?: Record<string, string | number>) => translate(store.language, text, params)
  const [selection, setSelection] = useState<{ scope: string; id: string } | null>(null)
  const [viewing, setViewing] = useState(false)
  const [tab, setTab] = useState<LogTab>('output')
  const selected = selection?.scope === scope ? selection.id : null
  const showing = viewing && selected !== null
  const current = useRef({ scope, showing, online })
  current.current = { scope, showing, online }
  const [list, setList] = useState<{ scope: string; rows: BackgroundTerminalInfo[]; status: Status; error?: string }>({
    scope,
    rows: [],
    status: online ? 'loading' : 'offline',
  })
  const listRef = useRef(list)
  listRef.current = list
  const detailKey = `${scope}:${selected ?? ''}`
  const [detail, setDetail] = useState<{ key: string; status: Status; record?: Inspection; error?: string }>({
    key: detailKey,
    status: 'loading',
  })
  const detailRef = useRef(detail)
  detailRef.current = detail
  const refresh = useRef<{ scope: string; run: () => Promise<void> } | null>(null)
  const inspect = useRef<{ key: string; run: () => Promise<void> } | null>(null)
  const generation = useRef(0)
  const acting = useRef(false)
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const valid = (source: string, epoch: number) =>
    current.current.scope === source &&
    current.current.showing &&
    current.current.online &&
    generation.current === epoch
  useEffect(() => {
    let active = true,
      revision = 0
    let previous = listRef.current.scope === scope ? listRef.current.rows : []
    const load = async () => {
      const mine = ++revision
      if (!online) {
        setList({ scope, rows: previous, status: 'offline' })
        return
      }
      setList({ scope, rows: previous, status: 'loading' })
      try {
        const all = await latest().invoke(hostId, 'term.background.list', taskId)
        if (!active || mine !== revision) return
        if (all.some((row) => row.taskId !== taskId))
          throw new Error('Background command details changed. Refresh before continuing.')
        // Only commands still running are listed; how a finished one ended stays in the thread's transcript.
        const rows = all.filter(live)
        previous = rows
        setList({ scope, rows, status: 'ready' })
      } catch (error) {
        if (active && mine === revision)
          setList({
            scope,
            rows: previous,
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          })
      }
    }
    refresh.current = { scope, run: load }
    void load()
    const off = latest().subscribe(hostId, (channel, value) => {
      if (channel === 'background:connection' || (channel === 'term:changed' && value.taskId === taskId)) void load()
    })
    return () => {
      active = false
      off()
    }
  }, [scope, hostId, taskId, online, latest])
  useEffect(() => {
    const epoch = ++generation.current
    acting.current = false
    setPending(false)
    setActionError(null)
    if (!showing || !selected)
      return () => {
        generation.current = epoch + 1
      }
    let active = true,
      revision = 0,
      hydrating = true,
      drawing: ReturnType<typeof setTimeout> | undefined
    let record = detailRef.current.key === detailKey ? detailRef.current.record : undefined
    const buffer = new TerminalOutputBuffer({ maxChars: MAX_OUTPUT, perTerminal: MAX_OUTPUT, terminals: 1 })
    const apply = (chunk: TerminalChunk) => {
      if (!record) return
      const unseen = unseenOutput(chunk, record.cursor)
      if (!unseen) return
      // Output in between never came, so it is read again rather than shown with a gap.
      if (unseen.reset) {
        void load()
        return
      }
      record = {
        ...record,
        output: (record.output + unseen.data).slice(-MAX_OUTPUT),
        cursor: chunk.cursor ?? record.cursor + unseen.data.length,
      }
      drawing ??= setTimeout(() => {
        drawing = undefined
        if (active)
          setDetail((shown) => (shown.status === 'ready' ? { key: detailKey, status: 'ready', record } : shown))
      }, DRAW_MS)
    }
    const load = async () => {
      const mine = ++revision
      if (!online) {
        setDetail({ key: detailKey, record, status: 'offline' })
        return
      }
      hydrating = true
      setDetail({ key: detailKey, record, status: 'loading' })
      try {
        const result = await latest().invoke(hostId, 'term.background.inspect', taskId, selected)
        if (!active || mine !== revision || generation.current !== epoch) return
        if (result.id !== selected || result.taskId !== taskId)
          throw new Error('Background command details changed. Refresh before continuing.')
        record = { ...result, output: result.output.slice(-MAX_OUTPUT) }
        hydrating = false
        buffer.drain().forEach(apply)
        setDetail({ key: detailKey, status: 'ready', record })
      } catch (error) {
        if (active && mine === revision)
          setDetail({
            key: detailKey,
            record,
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          })
      }
    }
    inspect.current = { key: detailKey, run: load }
    const off = latest().subscribe(hostId, (channel, value) => {
      if (!active) return
      if (channel === 'term:changed' && value.taskId === taskId) void load()
      if (channel === 'term:exit' && value.id === selected) void load()
      if (channel === 'background:connection' && !hydrating) void load()
      // The host held output back from a slow connection.
      if (channel === 'term:behind' && value.id === selected && !hydrating) void load()
      if (channel === 'term:data' && value.id === selected && typeof value.data === 'string') {
        const chunk: TerminalChunk = {
          id: selected,
          data: value.data,
          ...(typeof value.cursor === 'number' ? { cursor: value.cursor } : {}),
        }
        if (hydrating) buffer.add(chunk)
        else apply(chunk)
      }
    })
    // Asked for before the first read, so nothing printed after it is missed; only while this command is on screen.
    const unwatch = latest().watch(hostId, ['term:data', 'term:behind'], {
      'term:data': [selected],
      'term:behind': [selected],
    })
    void load()
    return () => {
      active = false
      unwatch()
      clearTimeout(drawing)
      generation.current = epoch + 1
      acting.current = false
      off()
    }
  }, [scope, hostId, taskId, showing, selected, detailKey, online, latest])

  // A command that ends leaves the list, and the list closes once nothing runs.
  const ready = list.scope === scope && list.status === 'ready'
  const all = backgroundCommands(list.scope === scope ? list.rows : [], providerCommands(chat))
  useEffect(() => {
    if (ready && open && !all.length) onClose()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the commands change
  }, [ready, all.length, open])
  const awaited = all.find(commandAwaited)
  const shown = detail.key === detailKey ? detail.record : undefined
  const output = useMemo(() => terminalLog(shown?.output ?? ''), [shown?.output])
  const canControl =
    showing &&
    online &&
    list.scope === scope &&
    list.status === 'ready' &&
    detail.key === detailKey &&
    detail.status === 'ready'
  const stop = async (command: BackgroundTerminalInfo, force: boolean, epoch: number) => {
    if (!valid(scope, epoch) || acting.current || !canControl) return
    acting.current = true
    setPending(true)
    setActionError(null)
    try {
      const fresh = await latest().invoke(hostId, 'term.background.inspect', taskId, command.id)
      if (!valid(scope, epoch)) return
      if (fresh.id !== command.id || fresh.taskId !== taskId)
        throw new Error('Background command details changed. Refresh before continuing.')
      if (!live(fresh) || !fresh.capabilities.stop)
        throw new Error('This command has no live process to control. Saved output is read-only.')
      if (force && (fresh.state !== 'stopping' || !fresh.capabilities.forceStop))
        throw new Error('Try a normal stop before force stop.')
      if (!force && fresh.state === 'stopping') return
      await latest().invoke(hostId, 'term.background.stop', taskId, command.id, force)
    } catch (error) {
      if (valid(scope, epoch)) setActionError(error instanceof Error ? error.message : String(error))
    } finally {
      if (valid(scope, epoch)) {
        acting.current = false
        setPending(false)
        if (refresh.current?.scope === scope) void refresh.current.run()
        if (inspect.current?.key === detailKey) void inspect.current.run()
      }
    }
  }
  // Both kinds of command ask before they stop.
  const confirmStop = (command: BackgroundTerminalInfo) => {
    const epoch = generation.current
    Alert.alert(t('Stop this command?'), t('The main thread keeps going.'), [
      { text: t('Cancel'), style: 'cancel' },
      { text: t('Stop'), style: 'destructive', onPress: () => void stop(command, false, epoch) },
    ])
  }
  const forceStop = (command: BackgroundTerminalInfo) => {
    const epoch = generation.current
    Alert.alert(
      t('Force stop'),
      `${command.command}\n\n${t('Force stop ends the command immediately without letting it clean up.')}`,
      [
        { text: t('Cancel'), style: 'cancel' },
        {
          text: t('Force stop'),
          style: 'destructive',
          onPress: () => {
            void stop(command, true, epoch)
          },
        },
      ],
    )
  }
  const stateOf = (command: BackgroundCommand) =>
    commandState(command)
      .map((part) => t(part))
      .join(' · ')
  const writable = canWriteHost(store.computers.find((entry) => entry.id === hostId))
  /** Whether the list's own Stop can end it: a phone has no hover, so Stop sits on the row rather than behind it. */
  const stoppable = (entry: BackgroundCommand) =>
    online &&
    writable &&
    (entry.kind === 'terminal'
      ? entry.terminal.state === 'running' && entry.terminal.capabilities.stop
      : !!chat.sessionId && helperActions(entry.task, online).canStop)
  // Asks first, as the command's own sheet does; the main thread keeps going.
  const stopFromList = (entry: BackgroundCommand) =>
    Alert.alert(t('Stop this command?'), t('The main thread keeps going.'), [
      { text: t('Cancel'), style: 'cancel' },
      {
        text: t('Stop'),
        style: 'destructive',
        onPress: () =>
          void (
            entry.kind === 'terminal'
              ? latest().invoke(hostId, 'term.background.stop', taskId, entry.id, false)
              : latest().invoke(hostId, 'agent.stopTask', chat.sessionId!, entry.id)
          )
            .catch((error: unknown) => Alert.alert(t('Could not stop'), String(error)))
            .finally(() => {
              if (refresh.current?.scope === scope) void refresh.current.run()
            }),
      },
    ])
  const openCommand = (picked: BackgroundCommand) => {
    onClose()
    setTimeout(() => {
      if (picked.kind === 'provider') {
        setCommand({ id: picked.id, name: picked.name })
        setCommandOpen(true)
      } else {
        setTab('output')
        setSelection({ scope, id: picked.id })
        setViewing(true)
      }
    }, NEXT_SHEET_MS)
  }
  const status = detail.key === detailKey ? detail.status : 'loading'
  const notice = !online
    ? t('Reconnect to see the latest output.')
    : status === 'error'
      ? t(detail.error ?? 'Could not load background commands.')
      : !shown
        ? t('Loading output…')
        : shown.cursor > shown.output.length
          ? t('Showing the latest output. Earlier output is left out.')
          : null
  return (
    <>
      {all.length ? (
        <ActivityPill
          icon={SquareTerminal}
          // A fixed name and a count, as the desktop's chip, so the row above the message box holds still. The agent
          // waiting on a command is not the person being needed, so it adds no badge; the working line says which.
          label={t('Commands')}
          count={all.length}
          accessibilityLabel={
            awaited
              ? `${t('Background commands')}, ${t('Waiting on {0}', { 0: clipCommand(awaited.name) })}`
              : t('Background commands')
          }
          onPress={onOpen}
        />
      ) : null}
      <Sheet open={open} onClose={onClose} title={t('Background commands')}>
        <View style={{ padding: space.l, gap: space.s }}>
          {/* The sheet belongs to the thread on screen and follows the host by itself, so it names neither and has no
              Refresh; a read that failed offers to try again. */}
          {!online && <T tone="text2">{t('Offline · last-known activity')}</T>}
          {list.scope === scope && list.status === 'loading' && !all.length && (
            <LoadingLine label={t('Loading background commands…')} />
          )}
          {list.scope === scope && list.status === 'error' && (
            <View style={{ gap: space.xs }}>
              <T tone="bad">{t(list.error ?? 'Could not load background commands.')}</T>
              <Button
                kind="ghost"
                title={t('Try again')}
                disabled={!online}
                onPress={() => {
                  if (refresh.current?.scope === scope) void refresh.current.run()
                }}
              />
            </View>
          )}
          {ready && !all.length && <T tone="text2">{t('No background commands are running.')}</T>}
          {all.length ? (
            <Card>
              {all.map((entry, index) => (
                <View key={`${entry.kind}:${entry.id}`}>
                  {index ? <Divider {...ACTIVITY_ITEM_DIVIDER} /> : null}
                  <ActivityItem
                    lead={<StatusGlyph status={commandStatus(entry, !online)} size={12} still label={null} />}
                    title={entry.name}
                    detail={stateOf(entry)}
                    detailTone={
                      commandAwaited(entry) ? 'need' : commandStatus(entry, !online) === 'running' ? 'accent' : 'text2'
                    }
                    accessibilityLabel={`${entry.name} · ${stateOf(entry)}`}
                    onPress={() => openCommand(entry)}
                    actions={
                      stoppable(entry) ? (
                        <Button
                          kind="ghost"
                          size="sm"
                          title={t('Stop')}
                          accessibilityLabel={t('Stop {0}', { 0: entry.name })}
                          onPress={() => stopFromList(entry)}
                        />
                      ) : null
                    }
                  />
                </View>
              ))}
            </Card>
          ) : null}
        </View>
      </Sheet>
      <Sheet
        open={showing}
        onClose={() => setViewing(false)}
        title={shown ? clipCommand(shown.command) : t('Command')}
        presentation="screen"
        scroll={false}
      >
        <LogBody
          tab={tab}
          onTab={setTab}
          input={shown ? `${shown.command}\n\n${t('Folder')}: ${shown.cwd}` : undefined}
          output={output}
          complete={!!shown}
          follow={!!shown && live(shown)}
          empty={shown ? t(live(shown) ? 'No output to show yet.' : 'No output') : ''}
          onLink={(kind, text) => void openTerminalLink(kind, text, shown?.cwd)}
          header={
            shown ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
                <T size={font.caption} tone={shown.state === 'failed' ? 'bad' : 'text2'} style={{ flexShrink: 1 }}>
                  {[
                    ...(online ? [] : [t('Last known')]),
                    stateOf({ kind: 'terminal', id: shown.id, name: shown.command, terminal: shown }),
                    ...(shown.exitCode ? [t('Exit code {0}', { 0: shown.exitCode })] : []),
                  ].join(' · ')}
                </T>
                {live(shown) ? (
                  <HelperTime
                    task={{ agentId: shown.id, name: shown.command, status: 'running', startedAt: shown.startedAt }}
                    online={online}
                  />
                ) : null}
              </View>
            ) : null
          }
          notice={
            notice ? (
              <View
                accessibilityLiveRegion="polite"
                style={{ flexDirection: 'row', alignItems: 'center', gap: space.m }}
              >
                <T size={font.caption} tone="text2" style={{ flex: 1 }}>
                  {notice}
                </T>
                {online && status === 'error' ? (
                  <LogAction
                    label={t('Try again')}
                    onPress={() => {
                      if (inspect.current?.key === detailKey) void inspect.current.run()
                    }}
                  />
                ) : null}
              </View>
            ) : null
          }
        >
          {actionError ? <T tone="bad">{plainErrorText(t(actionError), t)}</T> : null}
          {shown && live(shown) && shown.capabilities.stop ? (
            <Button
              kind="secondary"
              title={t(shown.state === 'stopping' ? 'Stopping' : 'Stop')}
              disabled={!canControl || pending || shown.state === 'stopping'}
              onPress={() => confirmStop(shown)}
            />
          ) : null}
          {shown?.state === 'stopping' && shown.capabilities.forceStop ? (
            <Button
              kind="destructive"
              title={t('Force stop')}
              disabled={!canControl || pending}
              onPress={() => forceStop(shown)}
            />
          ) : null}
        </LogBody>
      </Sheet>
      {command ? (
        <CommandSheet
          key={command.id}
          command={command}
          open={commandOpen}
          onClose={() => setCommandOpen(false)}
          chat={chat}
        />
      ) : null}
    </>
  )
}
