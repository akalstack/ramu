import { useCallback, useEffect, useState } from 'react'
import { Pressable, TextInput, View } from 'react-native'
import { holdStatus, limitedStartNote, roomAction } from '@ramu/shared/chat/threadStatus'
import type { AgentSettings, ParkedThread, UsageReading } from '@ramu/shared/types'
import { usageWindow } from '@ramu/shared/usage/presentation'
import { ArrowUp, ChevronsUp, CircleSlash, Clock, GitBranch, Hourglass, Pencil, Play, X } from '../icons'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { offerThreadUndo } from './ChatActions'
import type { ModelChoice } from './Composer'
import { useNearLimit } from './UsageLimitChip'
import { Markdown } from './Markdown'
import { UserBubble } from './Transcript'
import { useSheetInputStyle } from './SheetOptions'
import { SheetGroup, SheetOption } from './SheetOptions'
import { Button, Card, IconButton, Sheet, T } from './ui'

/**
 * A thread's parked start, as on the desktop: read while it has no agent and again whenever the host says it changed,
 * with the calls that edit it, message it and move it up the line. Null data once its agent started or when it never
 * waited, and always for Ramu's chat.
 */
export function useParkedThread(chat: Chat | undefined, skip = false) {
  const store = useStore()
  const [data, setData] = useState<ParkedThread | null>(null)
  const [version, setVersion] = useState(0)
  const host = chat?.computerId
  const taskId = chat?.taskId
  const wanted = !!chat && !skip && !chat.sessionId && !!taskId
  // Each read of the host's list after it changed carries a new snapshot time; the hold moves with the place in line.
  const hold = JSON.stringify(chat?.hold ?? null)
  useEffect(() => {
    if (!wanted || !host || !taskId) return setData(null)
    let current = true
    void store
      .invoke(host, 'threads.parked', taskId)
      .then((parked) => current && setData(parked))
      // An older host has no parked starts; the thread then opens as before.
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
      return false
    }
  }, [])
  const call = <T,>(work: (host: string, taskId: string) => Promise<T>) =>
    host && taskId ? act(() => work(host, taskId)) : Promise.resolve(false)
  return {
    data: wanted ? data : null,
    queue: (text: string) => call((h, id) => store.invoke(h, 'threads.queueParked', id, text)),
    edit: (edit: { prompt?: string; settings?: AgentSettings }) =>
      call((h, id) => store.invoke(h, 'threads.editParked', id, edit)),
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

/**
 * In place of an empty thread: the brief its agent starts with, editable until it starts, and the messages waiting with
 * it, each marked queued with a way to take it back. What it waits for reads in the thread's status above the box.
 */
export function ParkedBrief({
  parked,
  readOnly,
  onSave,
  onRemove,
  computerId,
}: {
  parked: ParkedThread
  readOnly: boolean
  computerId: string
  onSave: (prompt: string) => Promise<boolean>
  onRemove: (index: number) => void
}) {
  const { c } = useTheme()
  const say = useSay()
  const inputStyle = useSheetInputStyle()
  const [editing, setEditing] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    if (editing === null || !editing.trim()) return
    setSaving(true)
    if (await onSave(editing.trim())) setEditing(null)
    setSaving(false)
  }
  return (
    <View style={{ gap: space.m, paddingTop: space.m }}>
      <Card style={{ padding: space.m, gap: space.s }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <T size={font.caption} tone="text2" weight="600" style={{ flex: 1 }}>
            {say('Brief')}
          </T>
          {editing === null && !readOnly ? (
            <IconButton icon={Pencil} size={16} label={say('Edit brief')} onPress={() => setEditing(parked.prompt)} />
          ) : null}
        </View>
        {editing === null ? (
          <Markdown text={parked.prompt} density="compact" />
        ) : (
          <>
            <TextInput
              value={editing}
              onChangeText={setEditing}
              autoFocus
              multiline
              maxLength={100_000}
              placeholderTextColor={c.text3}
              accessibilityLabel={say('Brief')}
              style={[inputStyle, { minHeight: 140, maxHeight: 360, textAlignVertical: 'top' }]}
            />
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: space.s }}>
              <Button kind="ghost" title={say('Cancel')} onPress={() => setEditing(null)} />
              <Button
                title={say('Save')}
                disabled={saving || !editing.trim() || editing.trim() === parked.prompt}
                onPress={() => void save()}
              />
            </View>
          </>
        )}
      </Card>
      {parked.waiting.kind === 'thread' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.s }}>
          <GitBranch size={14} color={c.text2} />
          <T size={font.caption} tone="text2" style={{ flex: 1 }}>
            {say('Starts once “{0}” has stopped, on its latest commit', { 0: parked.waiting.title })}
          </T>
        </View>
      ) : null}
      {parked.messages.map((message, index) => (
        <View key={`${message.at}-${index}`} style={{ alignItems: 'flex-end', gap: space.xs }}>
          <UserBubble text={message.text} computerId={computerId} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Clock size={12} color={c.text2} />
            <T size={font.caption} tone="text2">
              {message.from
                ? say('Queued · from “{0}”', { 0: message.from })
                : say('Queued · sent when its agent starts')}
            </T>
            {!readOnly ? (
              <IconButton icon={X} size={14} label={say('Remove queued message')} onPress={() => onRemove(index)} />
            ) : null}
          </View>
        </View>
      ))}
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
  // Only a start not yet made is read: a thread already running shows its limit in the message box's own tray.
  const reading = useNearLimit(chat.computerId, parked ? parkedChoice(parked) : NO_CHOICE, !!parked)
  const hold = chat.hold
  if (!hold) return null
  const status = holdStatus(hold)
  const limited = parked && reading?.status === 'limited' ? reading : null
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
        accessibilityLabel={say(status.full, status.values)}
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
          {say(status.full, status.values)}
        </T>
      </Pressable>
      <Sheet open={open} onClose={() => setOpen(false)} title={say(status.short, status.values)}>
        <View style={{ paddingHorizontal: space.l + 4, gap: space.s }}>
          <T tone="text2">
            {say(status.full, status.values)}
            {status.next ? `. ${say(status.next)}` : ''}
          </T>
          {limited ? (
            <T tone="need" accessibilityRole="alert">
              {limitLine(limited, parked!.settings.autoFallback, say, store.language)}
            </T>
          ) : null}
        </View>
        {action || movable || cancellable ? (
          <SheetGroup>
            {action ? (
              <SheetOption
                icon={Play}
                title={say(action === 'continue' ? 'Continue now' : 'Start now')}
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
  return `${say(head!.text, head!.values)}. ${say(then!.text)}`
}
