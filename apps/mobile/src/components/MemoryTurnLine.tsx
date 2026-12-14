import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useRouter } from 'expo-router'
import { savedLine, usedLine, type MemoryNoteRef, type SavedMemoryNote } from '@ramu/shared/chat/memoryUse'
import type { Memory } from '@ramu/shared/types'
import { Brain } from '../icons'
import { useSay } from '../i18n'
import { useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { TranscriptItem } from '../runtime/types'
import { font, space, useTheme } from '../theme'
import { Button, Sheet, T, tap } from './ui'
import { afterDismissals } from '../runtime/presentation'

/**
 * The host's notes, read when a line needs a title the turn did not carry or its sheet opens, so each line names the note
 * it used and shows its text. The line keeps its one-line height while a title fills in.
 */
function useNotes(computerId: string, wanted: boolean): Memory[] | null {
  const store = useStore()
  const online = store.isOnline(computerId)
  const [notes, setNotes] = useState<Memory[] | null>(null)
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

/**
 * The quiet lines under a turn naming the person's notes it used and saved, as on the desktop: one line each, a count when
 * there are several. A line opens a sheet with each note, to open it in Memory, mark it not relevant, or undo a save.
 */
export function MemoryTurnLine({
  item,
  computerId,
}: {
  item: Extract<TranscriptItem, { kind: 'memory' }>
  computerId: string
}) {
  const say = useSay()
  const [open, setOpen] = useState<'used' | 'saved' | null>(null)
  const untitled = item.used.some((note) => !note.title)
  const notes = useNotes(computerId, untitled || open !== null)
  const note = (id: string) => notes?.find((m) => m.id === id)
  const used = item.used.map((ref) => ({ ...ref, title: ref.title ?? note(ref.id)?.title }))
  return (
    <>
      {used.length ? <Line text={usedLine(used, say)} onPress={() => setOpen('used')} /> : null}
      {item.saved.length ? <Line text={savedLine(item.saved, say)} onPress={() => setOpen('saved')} /> : null}
      <Sheet
        open={open !== null}
        onClose={() => setOpen(null)}
        title={open === 'saved' ? say('Saved to memory') : say('Notes this turn used')}
      >
        <View style={{ paddingBottom: space.l }}>
          {open === 'used'
            ? used.map((ref) => (
                <UsedNote
                  key={ref.id}
                  computerId={computerId}
                  note={ref}
                  memory={note(ref.id)}
                  request={item.request}
                  onOpen={() => setOpen(null)}
                />
              ))
            : open === 'saved'
              ? item.saved.map((saved) => (
                  <SavedNote
                    key={saved.id}
                    computerId={computerId}
                    note={saved}
                    memory={note(saved.id)}
                    onOpen={() => setOpen(null)}
                  />
                ))
              : null}
        </View>
      </Sheet>
    </>
  )
}

function Line({ text, onPress }: { text: string; onPress: () => void }) {
  const { c } = useTheme()
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.m, marginVertical: space.s }}>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={text}
        hitSlop={8}
        onPress={() => {
          tap()
          onPress()
        }}
        style={{ maxWidth: '78%', flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Brain size={12} color={c.text2} />
        <T size={font.caption} tone="text2" numberOfLines={1} style={{ flexShrink: 1 }}>
          {text}
        </T>
      </Pressable>
      <View style={{ flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: c.line2 }} />
    </View>
  )
}

/** One host action at a time, only where the host can take it. */
function useNoteAction(computerId: string) {
  const store = useStore()
  const [busy, setBusy] = useState(false)
  const viewer = store.computers.find((computer) => computer.id === computerId)?.access === 'viewer'
  const disabled = busy || viewer || !store.isOnline(computerId)
  const run = (work: () => Promise<unknown>, done: () => void) => {
    if (disabled) return
    tap()
    setBusy(true)
    void work()
      .then(done, showError)
      .finally(() => setBusy(false))
  }
  return { disabled, run, store }
}

function NoteRow({
  computerId,
  id,
  title,
  memory,
  status,
  action,
  onOpen,
}: {
  computerId: string
  id: string
  title: string
  memory: Memory | undefined
  /** What was done to it from here, said where its action was. */
  status: string | null
  action: React.ReactNode
  onOpen: () => void
}) {
  const router = useRouter()
  const say = useSay()
  return (
    <View style={{ paddingHorizontal: space.l, paddingVertical: space.s, gap: space.xs }}>
      <T size={font.cardTitle} weight="500" numberOfLines={2}>
        {title}
      </T>
      {memory ? (
        <T size={font.caption} tone="text2" numberOfLines={3}>
          {memory.content}
        </T>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.l, minHeight: 32 }}>
        <Button
          kind="ghost"
          size="sm"
          title={say('Open in Memory')}
          onPress={() => {
            onOpen()
            afterDismissals(() => router.push({ pathname: '/memory', params: { host: computerId, note: id } }))
          }}
        />
        {status ? (
          <T size={font.caption} tone="text2">
            {status}
          </T>
        ) : (
          action
        )}
      </View>
    </View>
  )
}

function UsedNote({
  computerId,
  note,
  memory,
  request,
  onOpen,
}: {
  computerId: string
  note: MemoryNoteRef
  memory: Memory | undefined
  request: string
  onOpen: () => void
}) {
  const say = useSay()
  const [marked, setMarked] = useState(false)
  const { disabled, run, store } = useNoteAction(computerId)
  return (
    <NoteRow
      computerId={computerId}
      id={note.id}
      title={note.title ?? say('A note no longer in memory')}
      memory={memory}
      status={marked ? say('Marked not relevant') : null}
      onOpen={onOpen}
      action={
        <Button
          kind="ghost"
          size="sm"
          title={say('Not relevant')}
          accessibilityLabel={say('Rank this note lower for requests like this one')}
          disabled={disabled || !request}
          onPress={() =>
            run(
              () => store.invoke(computerId, 'memory.notRelevant', note.id, request),
              () => setMarked(true),
            )
          }
        />
      }
    />
  )
}

function SavedNote({
  computerId,
  note,
  memory,
  onOpen,
}: {
  computerId: string
  note: SavedMemoryNote
  memory: Memory | undefined
  onOpen: () => void
}) {
  const say = useSay()
  const [undone, setUndone] = useState(false)
  const { disabled, run, store } = useNoteAction(computerId)
  const gone = undone || (note.change === 'added' && memory?.status === 'archived')
  return (
    <NoteRow
      computerId={computerId}
      id={note.id}
      title={memory?.title ?? note.title}
      memory={memory}
      status={gone ? say('Undone') : null}
      onOpen={onOpen}
      action={
        <Button
          kind="ghost"
          size="sm"
          title={say('Undo')}
          accessibilityLabel={
            note.change === 'added' ? say('Archive this new note') : say('Put back the text it had before')
          }
          disabled={disabled}
          onPress={() =>
            run(
              () => store.invoke(computerId, 'memory.undoChange', note.id),
              () => setUndone(true),
            )
          }
        />
      }
    />
  )
}
