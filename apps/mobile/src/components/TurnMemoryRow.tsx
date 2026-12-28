import { useEffect, useState } from 'react'
import { AccessibilityInfo, Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { memoryItemKind, memoryRow, type MemoryRowItem } from '@ramu/shared/chat/memoryRow'
import type { Memory } from '@ramu/shared/types'
import { Brain } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { TranscriptItem } from '../runtime/types'
import { font, space, TOUCH_TARGET, useTheme } from '../theme'
import { fixesSkill } from '@ramu/shared/learningReviews'
import { LearnedActions } from './LearningReviews'
import { useRememberedOpen } from './openRows'
import { TranscriptRow } from './TranscriptRow'
import { Button, T, tap } from './ui'

/**
 * The host's notes, read when a row needs a title the turn did not carry or is opened, so each line names its note as
 * it is called now. The row keeps its one-line height while a title fills in.
 */
function useNotes(computerId: string, wanted: boolean): Memory[] | undefined {
  const store = useStore()
  const online = store.isOnline(computerId)
  const [notes, setNotes] = useState<Memory[]>()
  useEffect(() => {
    if (!wanted || !online) return
    let active = true
    void store.invoke(computerId, 'memory.get').then(
      (snapshot) => active && setNotes(snapshot.memories),
      () => {},
    )
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read again only when it is wanted or the host comes back
  }, [computerId, wanted, online])
  return notes
}

/** What the person did from a row; the list reuses a drawn row for another turn, whose own it then is not. */
interface Done {
  row: string
  /** The notes and reviews undone or marked, with how many of its items Undo left alone. */
  kept: ReadonlyMap<string, number>
}

const NOTHING: ReadonlyMap<string, number> = new Map()

/**
 * What a turn did with the person's memory, as one row under it, as on the desktop: the notes it saved and used and what
 * was learned from it. It opens to a line for each, whose title opens the note in Memory, with its own action.
 */
export function TurnMemoryRow({
  item,
  computerId,
}: {
  item: Extract<TranscriptItem, { kind: 'memory' }>
  computerId: string
}) {
  const { c } = useTheme()
  const say = useSay()
  const memoryKey = `memory:${item.id}`
  const [open] = useRememberedOpen(memoryKey)
  const notes = useNotes(computerId, open || item.used.some((note) => !note.title))
  const [state, setState] = useState<Done>({ row: item.id, kept: NOTHING })
  const kept = state.row === item.id ? state.kept : NOTHING
  const row = memoryRow({ memory: item, learned: item.learned ?? [], notes, done: new Set(kept.keys()) }, say)
  if (!row) return null
  return (
    <TranscriptRow
      label={row.title}
      icon={<Brain size={14} color={c.text2} />}
      title={row.title}
      note={row.note}
      memoryKey={memoryKey}
    >
      <View>
        {row.items.map((entry) => (
          <MemoryLine
            key={`${entry.kind}:${entry.id}`}
            computerId={computerId}
            item={entry}
            request={item.request}
            kept={kept.get(entry.id) ?? 0}
            onDone={(count) =>
              setState((before) => ({
                row: item.id,
                kept: new Map(before.row === item.id ? before.kept : NOTHING).set(entry.id, count),
              }))
            }
          />
        ))}
      </View>
    </TranscriptRow>
  )
}

/** One line of the opened row: what happened, to what, and its own action, whose result takes the action's place. */
function MemoryLine({
  computerId,
  item,
  request,
  kept,
  onDone,
}: {
  computerId: string
  item: MemoryRowItem
  request: string
  /** How many items Undo left alone because they changed since. */
  kept: number
  onDone: (kept: number) => void
}) {
  const router = useRouter()
  const say = useSay()
  const kind = memoryItemKind(item, say)
  const words = (
    <T size={font.cardTitle} numberOfLines={2}>
      <T size={font.caption} tone="text3">
        {`${kind} · `}
      </T>
      {item.title}
      {item.kind === 'learned' && fixesSkill(item.job) ? (
        <T size={font.caption} tone="text3">
          {` · ${say('Fixed while in use')}`}
        </T>
      ) : null}
    </T>
  )
  const status = item.done ? (
    <T size={font.caption} tone="text2" style={{ paddingHorizontal: space.s }}>
      {item.kind === 'used' ? say('Marked not relevant') : kept ? say('Undone, {0} kept', { 0: kept }) : say('Undone')}
    </T>
  ) : null
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: TOUCH_TARGET }}>
      {item.kind === 'learned' ? (
        <View style={{ flex: 1, minWidth: 0 }}>{words}</View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${kind}: ${item.title}`}
          accessibilityHint={say('Open in Memory')}
          onPress={() => {
            tap()
            router.push({ pathname: '/memory', params: { host: computerId, note: item.id } })
          }}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: TOUCH_TARGET,
            justifyContent: 'center',
            opacity: pressed ? 0.6 : 1,
          })}
        >
          {words}
        </Pressable>
      )}
      {item.kind === 'learned' ? (
        <LearnedActions computerId={computerId} job={item.job} title={item.title} undone={status} onUndone={onDone} />
      ) : (
        (status ?? <NoteAction computerId={computerId} item={item} request={request} onDone={() => onDone(0)} />)
      )}
    </View>
  )
}

/** Undo for a note the turn saved, Not relevant for one it used: one at a time, and only where the host can take it. */
function NoteAction({
  computerId,
  item,
  request,
  onDone,
}: {
  computerId: string
  item: Exclude<MemoryRowItem, { kind: 'learned' }>
  request: string
  onDone: () => void
}) {
  const store = useStore()
  const say = useSay()
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((computer) => computer.id === computerId)?.access === 'viewer'
  const used = item.kind === 'used'
  const label = used ? say('Not relevant') : say('Undo')
  const press = () => {
    tap()
    setBusy(true)
    void (
      used
        ? store.invoke(computerId, 'memory.notRelevant', item.id, request)
        : store.invoke(computerId, 'memory.undoChange', item.id)
    )
      .then(() => {
        onDone()
        AccessibilityInfo.announceForAccessibility(used ? say('Marked not relevant') : say('Undone'))
      }, showError)
      .finally(() => setBusy(false))
  }
  return (
    <Button
      kind="ghost"
      size="sm"
      title={label}
      accessibilityLabel={say('{0}: {1}', { 0: label, 1: item.title })}
      accessibilityHint={
        used
          ? say('Rank this note lower for requests like this one')
          : item.change === 'added'
            ? say('Archive this new note')
            : say('Put back the text it had before')
      }
      disabled={busy || viewer || !store.isOnline(computerId) || (used && !request)}
      onPress={press}
    />
  )
}
