import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { holdStatus, holdWaitText, limitedStartNote, roomAction, roomActionLabel } from '@ramu/shared/chat/threadStatus'
import { limitMoves } from '@ramu/shared/chat/startLimit'
import { noFallbackText } from '@ramu/shared/providers/fallbackRows'
import type { NoFallbackReason } from '@ramu/shared/providers/routing'
import type { AgentSettings, Attachment, FileContext, ParkedThread, UsageReading } from '@ramu/shared/types'
import { usageWindow } from '@ramu/shared/usage/presentation'
import { ArrowUp, ChevronsUp, CircleSlash, Clock, Hourglass, Pencil, Play, X } from '../icons'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, slopFor, space, transcriptRow, useTheme } from '../theme'
import { offerThreadUndo } from './ChatActions'
import type { ModelChoice } from './Composer'
import { ChooseAnother, LimitMoves, SetUpFallback } from './LimitMoves'
import { useNearLimit } from './PlanUsage'
import { AttachmentTile, IncomingRow, UserBubble } from './Transcript'
import { messageSender } from '@ramu/shared/chat/messageSender'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, IconButton, Sheet, T, TextField } from './ui'

/**
 * A thread's parked start, as on the desktop: read while it has no agent and again whenever the host says it changed,
 * with the calls that edit it, message it and move it up the line. Null data once its agent started or when it never
 * waited.
 */
export function useParkedThread(chat: Chat | undefined) {
  const store = useStore()
  const [data, setData] = useState<ParkedThread | null>(null)
  const [version, setVersion] = useState(0)
  const host = chat?.computerId
  const taskId = chat?.taskId
  const wanted = !!chat && !chat.sessionId && !!taskId
  // Each read of the host's list after it changed carries a new snapshot time; the hold moves with the place in line.
  const hold = JSON.stringify(chat?.hold ?? null)
  useEffect(() => {
    if (!wanted || !host || !taskId) return setData(null)
    let current = true
    void store
      .invoke(host, 'threads.parked', taskId)
      .then((parked) => current && setData(parked))
      .catch(() => current && setData(null))
    return () => {
      current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on [wanted, host, taskId, hold, chat?.snapshotAt, version] by design; the store is current as of that run
  }, [wanted, host, taskId, hold, chat?.snapshotAt, version])
  const act = useCallback(async (call: () => Promise<ParkedThread | unknown>) => {
    try {
      const result = await call()
      if (result && typeof result === 'object' && 'prompt' in result) setData(result as ParkedThread)
      setVersion((n) => n + 1)
      return true
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
      setVersion((n) => n + 1)
      return false
    }
  }, [])
  const call = <T,>(work: (host: string, taskId: string) => Promise<T>) =>
    host && taskId ? act(() => work(host, taskId)) : Promise.resolve(false)
  return {
    data: wanted ? data : null,
    queue: (text: string, attachments: string[] = [], context: FileContext[] = []) =>
      call((h, id) =>
        // An older host takes words alone.
        data?.takesFiles
          ? store.invoke(h, 'threads.queueParked', id, text, attachments, context)
          : store.invoke(h, 'threads.queueParked', id, text),
      ),
    edit: (edit: { prompt?: string; settings?: AgentSettings; attachments?: string[] }) => {
      // The model control names a pick at once; a refusal reads the start again.
      const { settings } = edit
      if (settings) setData((current) => current && { ...current, settings })
      return call((h, id) => store.invoke(h, 'threads.editParked', id, edit))
    },
    unqueue: (index: number) => call((h, id) => store.invoke(h, 'threads.unqueueParked', id, index)),
  }
}

/** The model a parked thread starts with, as the message box's model control shows it. */
export function parkedChoice(parked: ParkedThread): ModelChoice {
  const { provider, model, effort, ...settings } = parked.settings
  return { provider, model, effort: effort ?? '', settings }
}

/** The message box's pick, as settings for a parked start: what it does not pick stays as it was. */
export function parkedSettings(parked: ParkedThread, choice: ModelChoice): AgentSettings {
  return {
    ...parked.settings,
    ...choice.settings,
    provider: choice.provider,
    model: choice.model,
    effort: (choice.effort || null) as AgentSettings['effort'],
  }
}

/** A button's tap area ends at its parent's edge: room the layout does not see lets a queued line's buttons be hit. */
const ROOM = { paddingVertical: slopFor(16), marginVertical: -slopFor(16) }

/**
 * In place of an empty thread, the conversation it becomes, as on the desktop: the first message as the person's
 * bubble (or, written by a chat or thread, as an incoming message) with a quiet line under it saying it sends when the
 * thread starts and what it waits for, then each message queued after it. The first message edits in place.
 */
export function ParkedConversation({
  parked,
  chat,
  readOnly,
  onSave,
  onRemove,
}: {
  parked: ParkedThread
  chat: Chat
  readOnly: boolean
  onSave: (edit: { prompt: string; attachments?: string[] }) => Promise<boolean>
  onRemove: (index: number) => void
}) {
  const say = useSay()
  const latest = useLatestStore()
  const store = useStore()
  const [editing, setEditing] = useState<{ text: string; files: Attachment[] } | null>(null)
  const [saving, setSaving] = useState(false)
  const startEditing = () => setEditing({ text: parked.prompt, files: parked.attachments ?? [] })
  const unchanged =
    !!editing && editing.text.trim() === parked.prompt && editing.files.length === (parked.attachments?.length ?? 0)
  const empty = !!editing && !editing.text.trim() && !editing.files.length
  const save = async () => {
    if (!editing || empty) return
    setSaving(true)
    const saved = await onSave({
      prompt: editing.text.trim(),
      ...(parked.takesFiles ? { attachments: editing.files.map((file) => file.id) } : {}),
    })
    if (saved) setEditing(null)
    setSaving(false)
  }
  const sender = messageSender(parked.from)
  const after = parked.waiting.kind === 'thread' ? parked.waiting : null
  const stopped = parked.waiting.kind === 'stopped'
  const failure = parked.waiting.kind === 'stopped' ? parked.waiting.reason : undefined
  const unfinished = parked.waiting.kind === 'stopped' ? parked.waiting.after : undefined
  const firstText = sender.kind === 'person' && sender.text ? sender.text : parked.prompt
  const own = sender.kind === 'person'
  const status = (
    <MessageStatus
      own={own || editing !== null}
      text={
        unfinished
          ? say('Stopped before it started · “{0}” was marked done before it finished', { 0: unfinished.title })
          : failure
            ? say('Could not start: {0}', { 0: failure })
            : stopped
              ? say('Stopped before it started · not in the waiting line')
              : after
                ? say('Sends when it starts · after {0}', { 0: after.title })
                : say('Sends when it starts · waiting for room')
      }
    >
      {editing === null && !readOnly ? (
        <IconButton icon={Pencil} size={16} label={say('Edit message')} onPress={startEditing} />
      ) : null}
      {stopped && !readOnly ? (
        <Pressable
          accessibilityRole="button"
          hitSlop={{ top: slopFor(16), bottom: slopFor(16) }}
          onPress={() =>
            void store
              .invoke(chat.computerId, 'threads.startNow', chat.taskId)
              .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
          }
        >
          <T size={font.caption} tone="text2" weight="600">
            {say('Start now')}
          </T>
        </Pressable>
      ) : null}
      {(after || stopped) && !readOnly ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint={say('Marks it done; Undo puts it back in its place.')}
          // Its caption is about 16pt tall.
          hitSlop={{ top: slopFor(16), bottom: slopFor(16) }}
          onPress={() =>
            void store
              .invoke(chat.computerId, 'tasks.done', chat.taskId, true)
              .then(() => offerThreadUndo(latest(), chat, 'done'))
              .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
          }
        >
          <T size={font.caption} tone="text2" weight="600">
            {say('Cancel start')}
          </T>
        </Pressable>
      ) : null}
    </MessageStatus>
  )
  return (
    <View style={{ gap: space.l, paddingTop: space.m }}>
      {editing !== null ? (
        <View style={{ gap: space.s }}>
          {editing.files.map((file) => (
            <View key={file.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
              <AttachmentTile file={file} computerId={chat.computerId} />
              <IconButton
                icon={X}
                size={14}
                label={say('Remove {0}', { 0: file.name })}
                onPress={() => setEditing({ ...editing, files: editing.files.filter((entry) => entry.id !== file.id) })}
              />
            </View>
          ))}
          <TextField
            value={editing.text}
            onChangeText={(text) => setEditing({ ...editing, text })}
            autoFocus
            multiline
            maxLength={100_000}
            accessibilityLabel={say('Edit message')}
            style={{ minHeight: 140, maxHeight: 360, textAlignVertical: 'top' }}
          />
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.s }}>
            <Button kind="ghost" title={say('Cancel')} onPress={() => setEditing(null)} />
            <Button title={say('Save')} disabled={saving || empty || unchanged} onPress={() => void save()} />
          </View>
          {status}
        </View>
      ) : own ? (
        <WaitingBubble text={firstText} files={parked.attachments} chat={chat} status={status} />
      ) : (
        <IncomingRow
          from={parked.from}
          chat={chat}
          at={chat.createdAt}
          status={<WithFiles files={parked.attachments} computerId={chat.computerId} status={status} />}
        />
      )}
      {parked.messages.map((message, index) => {
        const origin =
          message.origin ??
          (message.from ? { kind: 'thread-message' as const, title: message.from, detail: message.text } : undefined)
        const theirs = !!origin && messageSender(origin).kind !== 'person'
        const queued = (
          <MessageStatus own={!theirs} text={say('Queued · sent after the first message')}>
            {!readOnly ? (
              <IconButton icon={X} size={14} label={say('Drop this waiting message')} onPress={() => onRemove(index)} />
            ) : null}
          </MessageStatus>
        )
        return theirs ? (
          <IncomingRow
            key={`${message.at}-${index}`}
            from={origin}
            chat={chat}
            at={message.at}
            status={<WithFiles files={message.attachments} computerId={chat.computerId} status={queued} />}
          />
        ) : (
          <WaitingBubble
            key={`${message.at}-${index}`}
            text={message.text}
            files={message.attachments}
            chat={chat}
            status={queued}
          />
        )
      })}
    </View>
  )
}

/** The person's own message with where it stands right under it. */
function WaitingBubble({
  text,
  files,
  chat,
  status,
}: {
  text: string
  files?: Attachment[]
  chat: Chat
  status: ReactNode
}) {
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ alignItems: 'flex-end' }}>
        <UserBubble text={text} attachments={files} chat={chat} />
      </View>
      {status}
    </View>
  )
}

/** An incoming message's row has no place for files of its own, so they sit with its status. */
function WithFiles({ files, computerId, status }: { files?: Attachment[]; computerId: string; status: ReactNode }) {
  if (!files?.length) return status
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {files.map((file) => (
          <AttachmentTile key={file.id} file={file} computerId={computerId} />
        ))}
      </View>
      {status}
    </View>
  )
}

/**
 * One quiet line saying where a waiting message stands: under the person's bubble at the right, as the bubble is; in an
 * incoming message's row its last line, with its clock in the marks' column and its words under the title.
 */
function MessageStatus({ own, text, children }: { own: boolean; text: string; children?: ReactNode }) {
  const { c } = useTheme()
  return (
    <View
      accessibilityRole="text"
      pointerEvents="box-none"
      style={[
        {
          flexDirection: 'row',
          flexWrap: own ? 'wrap' : 'nowrap',
          alignItems: 'center',
          justifyContent: own ? 'flex-end' : 'flex-start',
          gap: own ? 6 : transcriptRow.gap,
        },
        ROOM,
      ]}
    >
      <View style={own ? undefined : { width: transcriptRow.mark, alignItems: 'center' }}>
        <Clock size={12} color={c.text2} />
      </View>
      <T size={font.caption} tone="text2" style={own ? { flexShrink: 1 } : { flex: 1 }}>
        {text}
      </T>
      {children}
    </View>
  )
}

const NO_CHOICE: ModelChoice = { provider: 'claude-code', model: '', effort: '' }

/**
 * One quiet line over the message box, only while this thread's turn is held: "Waiting for room · 2nd in line · low on
 * memory", the host's own reason. No chip about the host being busy otherwise. A tap opens
 * why it waits and what happens next, with Start now, Move up, Move to front and Cancel start. A start whose model is at
 * a usage limit also says there what that limit does once there is room, so the two chips tell one story.
 */
export function WaitingChip({
  chat,
  parked,
  readOnly,
}: {
  chat: Chat
  parked: ParkedThread | null
  readOnly: boolean
}) {
  const say = useSay()
  const { c } = useTheme()
  const store = useStore()
  const latest = useLatestStore()
  const [open, setOpen] = useState(false)
  const since = chat.hold?.kind === 'room' || chat.hold?.kind === 'command' ? chat.hold.since : undefined
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (since === undefined) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 5000)
    return () => clearInterval(timer)
  }, [since])
  // Only a start not yet made is read: a thread already running shows its limit in the message box's own tray.
  const reading = useNearLimit(chat.computerId, parked ? parkedChoice(parked) : NO_CHOICE, !!parked)
  const hold = chat.hold
  if (!hold) return null
  const status = holdStatus(hold)
  const wait = holdWaitText(hold, say, now)
  const limited = parked && reading?.status === 'limited' ? reading : null
  const noFallback = chat.startLimit?.noFallback
  const action = readOnly ? null : roomAction(chat)
  const room = hold.kind === 'room' ? hold : null
  const movable = !readOnly && !!room && (room.position ?? 1) > 1
  const cancellable = !readOnly && !chat.sessionId && !!room && !room.next
  const run = (work: () => Promise<unknown>) => {
    setOpen(false)
    void work().catch((error: unknown) => showError(error instanceof Error ? error.message : String(error)))
  }
  const move = (to: 'up' | 'front') => run(() => store.invoke(chat.computerId, 'threads.moveParked', chat.taskId, to))
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={wait.line}
        accessibilityHint={say('Waiting options')}
        hitSlop={{ top: 8, bottom: 8 }}
        onPress={() => setOpen(true)}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 6,
          flex: 1,
          minWidth: 0,
          minHeight: 28,
          paddingHorizontal: space.xs,
          opacity: pressed ? 0.6 : 1,
        })}
      >
        <Hourglass size={12} color={limited ? c.need : c.text3} />
        <T size={font.caption} tone={limited ? 'need' : 'text2'} numberOfLines={1} style={{ flexShrink: 1 }}>
          {wait.compact}
        </T>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={say(status.short, status.values)}>
        <View style={{ paddingHorizontal: space.l + 4, gap: space.s }}>
          <T tone="text2">
            {wait.line}
            {status.next ? `. ${say(status.next)}` : ''}
          </T>
          {limited ? (
            <T tone="need" accessibilityRole="alert">
              {limitLine(limited, parked!.settings.autoFallback, say, store.language, noFallback)}
            </T>
          ) : null}
          <LimitMoves
            computerId={chat.computerId}
            moves={limitMoves(
              [chat],
              store.chats.filter((entry) => entry.computerId === chat.computerId),
              (entry) => entry.taskId,
            )}
          />
          {chat.startLimit ? <ChooseAnother computerId={chat.computerId} chats={[chat]} /> : null}
          {noFallback ? <SetUpFallback computerId={chat.computerId} reason={noFallback} /> : null}
        </View>
        {action || movable || cancellable ? (
          <SheetGroup>
            {action ? (
              <SheetOption
                icon={Play}
                title={say(roomActionLabel(action))}
                onPress={() => run(() => store.invoke(chat.computerId, 'threads.startNow', chat.taskId))}
              />
            ) : null}
            {movable ? (
              <>
                <SheetOption icon={ArrowUp} title={say('Move up')} onPress={() => move('up')} />
                <SheetOption icon={ChevronsUp} title={say('Move to front')} onPress={() => move('front')} />
              </>
            ) : null}
            {cancellable ? (
              <SheetOption
                icon={CircleSlash}
                danger
                title={say('Cancel start')}
                help={say('Marks it done; Undo puts it back in its place.')}
                onPress={() =>
                  run(async () => {
                    await store.invoke(chat.computerId, 'tasks.done', chat.taskId, true)
                    offerThreadUndo(latest(), chat, 'done')
                  })
                }
              />
            ) : null}
          </SheetGroup>
        ) : null}
      </Sheet>
    </>
  )
}

/** "Claude weekly limit reached, resets Wed 12:59. If it still is when there is room, …" */
function limitLine(
  reading: UsageReading,
  autoFallback: boolean | undefined,
  say: ReturnType<typeof useSay>,
  language: 'en' | 'id',
  noFallback?: NoFallbackReason,
) {
  const resets = reading.resetsAt
    ? new Date(reading.resetsAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
    : null
  const [head, then] = limitedStartNote(
    reading,
    autoFallback,
    usageWindow(reading, false, language).toLowerCase(),
    resets,
  )
  return `${say(head!.text, head!.values)}. ${say(noFallback ? noFallbackText(noFallback) : then!.text)}`
}
