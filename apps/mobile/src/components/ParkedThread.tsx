import { useCallback, useEffect, useState } from 'react'
import { TextInput, View } from 'react-native'
import type { AgentSettings, ParkedThread } from '@ramu/shared/types'
import { Clock, GitBranch, Pencil, X } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import type { ModelChoice } from './Composer'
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
