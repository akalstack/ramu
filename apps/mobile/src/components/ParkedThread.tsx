import { useCallback, useEffect, useState } from 'react'
import { TextInput, View } from 'react-native'
import { holdStatus, limitedStartNote, roomAction } from '@ramu/shared/chat/threadStatus'
import type { AgentSettings, ParkedThread, UsageReading } from '@ramu/shared/types'
import { usageWindow } from '@ramu/shared/usage/presentation'
import { CircleSlash, Clock, GitBranch, Hourglass, Pencil, Play, X } from '../icons'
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
import { Button, Card, IconButton, T } from './ui'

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
          <T size={font.caption} tone="muted" weight="600" style={{ flex: 1 }}>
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
              placeholderTextColor={c.placeholder}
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
          <GitBranch size={14} color={c.muted} />
          <T size={font.caption} tone="muted" style={{ flex: 1 }}>
            {say('Starts once “{0}” has stopped, on its latest commit', { 0: parked.waiting.title })}
          </T>
        </View>
      ) : null}
      {parked.messages.map((message, index) => (
        <View key={`${message.at}-${index}`} style={{ alignItems: 'flex-end', gap: space.xs }}>
          <UserBubble text={message.text} computerId={computerId} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
            <Clock size={12} color={c.muted} />
            <T size={font.caption} tone="muted">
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
 * Above the message box while the thread waits, as the desktop's host notes: why it waits and its place in line, what
 * happens next, and Start now and Cancel start. A start whose model is at a usage limit also says what that limit does
 * once there is room, so the limit chip below and the place in line never read as two unrelated stories.
 */
export function WaitingNotice({
  chat,
  parked,
  readOnly,
}: {
  chat: Chat
  parked: ParkedThread | null
  readOnly: boolean
}) {
  const { c } = useTheme()
  const say = useSay()
  const store = useStore()
  const latest = useLatestStore()
  // Only a start not yet made is read: a thread already running shows its limit in the message box's own tray.
  const reading = useNearLimit(chat.computerId, parked ? parkedChoice(parked) : NO_CHOICE, !!parked)
  const hold = chat.hold
  const status = hold ? holdStatus(hold) : null
  const limited = parked && reading?.status === 'limited' ? reading : null
  if (!status && !limited) return null
  const action = roomAction(chat)
  const cancellable = !chat.sessionId && hold?.kind === 'room' && !hold.next
  const run = async (work: () => Promise<unknown>) => {
    try {
      await work()
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <View
      accessibilityRole="summary"
      style={{ paddingHorizontal: space.l, paddingVertical: space.xs, gap: space.xs }}
      testID="waiting-notice"
    >
      {status ? (
        <View style={{ flexDirection: 'row', gap: space.s }}>
          <View style={{ paddingTop: 2 }}>
            <Hourglass size={14} color={c.muted} />
          </View>
          <T size={font.caption} tone="soft" style={{ flex: 1 }}>
            {say(status.full, status.values)}
            {status.next ? ` · ${say(status.next)}` : ''}
          </T>
        </View>
      ) : null}
      {limited ? (
        <T size={font.caption} tone="warn" accessibilityRole="alert">
          {limitLine(limited, parked!.settings.autoFallback, say, store.language)}
        </T>
      ) : null}
      {!readOnly && (action || cancellable) ? (
        <View style={{ flexDirection: 'row', gap: space.s }}>
          {action ? (
            <Button
              kind="secondary"
              icon={Play}
              title={say(action === 'continue' ? 'Continue now' : 'Start now')}
              onPress={() => void run(() => store.invoke(chat.computerId, 'threads.startNow', chat.taskId))}
            />
          ) : null}
          {cancellable ? (
            <Button
              kind="ghost"
              icon={CircleSlash}
              title={say('Cancel start')}
              onPress={() =>
                void run(async () => {
                  await store.invoke(chat.computerId, 'tasks.done', chat.taskId, true)
                  offerThreadUndo(latest(), chat, 'done')
                })
              }
            />
          ) : null}
        </View>
      ) : null}
    </View>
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
