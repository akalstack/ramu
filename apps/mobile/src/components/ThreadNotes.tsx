import { useState } from 'react'
import { View } from 'react-native'
import { useRouter } from 'expo-router'
import { EVENT_MARKS } from '@ramu/shared/chat/eventMarks'
import { threadNote, type ThreadNoteEvent } from '@ramu/shared/chat/threadCard'
import { threadNotesView, undoneNotesText, undoThreadNotes } from '@ramu/shared/chat/threadNotes'
import { useSay } from '../i18n'
import { useLatestStore, useStore } from '../runtime/store'
import { showError } from '../runtime/toast'
import type { Chat } from '../runtime/types'
import { font, space, transcriptRow as ROW } from '../theme'
import { EventIcon } from './EventIcon'
import { ThreadPlaceLine, useThreadPlace } from './ThreadPlaceLine'
import { RowAction, TranscriptRow, TranscriptRowGroup } from './TranscriptRow'
import { T } from './ui'

/** The threads on this chat's host, opening one, and taking back what was done to one. */
export function useNotedThreads(chat: Chat) {
  const store = useStore()
  const latestStore = useLatestStore()
  const router = useRouter()
  const find = (chats: readonly Chat[], taskId: string) =>
    chats.find((other) => other.computerId === chat.computerId && other.taskId === taskId)
  return {
    viewer: store.computers.some((pc) => pc.id === chat.computerId && pc.access === 'viewer'),
    threadOf: (taskId: string) => find(store.chats, taskId),
    /** As the store has it now, for work that goes on after this was drawn. */
    latestOf: (taskId: string) => find(latestStore().chats, taskId),
    open: (taskId: string) =>
      router.push({ pathname: '/chat/[id]', params: { id: latestStore().resolveChat(chat.computerId, taskId) } }),
    undo: (event: ThreadNoteEvent) =>
      latestStore().invoke(
        chat.computerId,
        event.kind === 'thread-done' ? 'tasks.done' : 'tasks.archive',
        event.taskId,
        false,
      ),
  }
}

const viewed = (thread: Chat | undefined) => thread && { task: thread, goal: thread.goal ?? thread.goalState }

/** The thread's project, where it is not the one being read. */
function useNoteProject(thread: Chat | undefined, title: string, chat: Chat) {
  const { place, project } = useThreadPlace({ live: thread, computerId: chat.computerId, name: title, here: chat })
  return place.project ? <ThreadPlaceLine place={place} project={project} /> : undefined
}

export function UndoNote({
  title,
  disabled,
  undo,
  onUndone,
}: {
  title: string
  disabled: boolean
  undo: () => Promise<unknown>
  onUndone?: () => void
}) {
  const say = useSay()
  const [busy, setBusy] = useState(false)
  return (
    <RowAction
      label={say('Undo')}
      spoken={`${say('Undo')}: ${title}`}
      quiet
      busy={busy || disabled}
      onPress={() => {
        setBusy(true)
        void undo()
          .then(onUndone)
          .catch((error: unknown) => showError(error instanceof Error ? error.message : String(error), { again: true }))
          .finally(() => setBusy(false))
      }}
    />
  )
}

/**
 * What happened to threads (an agent marked one done, Ramu archived one, one started after waiting for room), told in
 * one row as on the desktop. About a single thread it says what happened and then the title, and opens the thread.
 * Several back to back are counted in that same row, which opens to a line each saying how the thread stands now; closed,
 * it still says how many need the person or failed.
 */
export function ThreadNotes({ id, notes, chat }: { id: string; notes: readonly ThreadNoteEvent[]; chat: Chat }) {
  return new Set(notes.map((note) => note.taskId)).size > 1 ? (
    <NotesGroup id={id} notes={notes} chat={chat} />
  ) : (
    <NoteLine event={notes.at(-1)!} chat={chat} />
  )
}

function NoteLine({ event, chat }: { event: ThreadNoteEvent; chat: Chat }) {
  const say = useSay()
  const threads = useNotedThreads(chat)
  const [undone, setUndone] = useState(false)
  const thread = threads.threadOf(event.taskId)
  const note = threadNote(event, thread, undone)
  const title = thread?.title || event.title
  const project = useNoteProject(thread, title, chat)
  return (
    <TranscriptRow
      label={say(note.text, { ...note.values, 0: title })}
      icon={<EventIcon mark={note.kind} />}
      lead={say(EVENT_MARKS[note.kind].label)}
      title={title}
      titleLines={2}
      aside={project}
      hint={thread ? say('Open thread') : undefined}
      onPress={thread ? () => threads.open(event.taskId) : undefined}
      actions={
        note.undoable ? (
          <UndoNote
            title={title}
            disabled={threads.viewer}
            undo={() => threads.undo(event)}
            onUndone={() => setUndone(true)}
          />
        ) : null
      }
    />
  )
}

function NotesGroup({ id, notes, chat }: { id: string; notes: readonly ThreadNoteEvent[]; chat: Chat }) {
  const say = useSay()
  const threads = useNotedThreads(chat)
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState('')
  const view = threadNotesView(notes, (taskId) => viewed(threads.threadOf(taskId)), say)
  const undoable = view.rows.filter((row) => row.undo).length > 1
  const undoAll = () => {
    setBusy(true)
    setOutcome('')
    void undoThreadNotes(notes, (taskId) => viewed(threads.latestOf(taskId)), threads.undo)
      .then((result) => setOutcome(undoneNotesText(result, say)))
      .finally(() => setBusy(false))
  }
  return (
    <TranscriptRowGroup
      title={view.title}
      icon={<EventIcon mark={view.mark} />}
      flags={view.flags}
      memoryKey={`events:${id}`}
    >
      {view.rows.map((row) => (
        <NotedThread key={row.taskId} row={row} chat={chat} threads={threads} />
      ))}
      {undoable || busy || outcome ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: ROW.indent - ROW.pad }}>
          {undoable || busy ? (
            <RowAction label={say('Undo all')} quiet busy={busy || threads.viewer} onPress={undoAll} />
          ) : null}
          <T
            size={font.caption}
            tone="text2"
            accessibilityLiveRegion="polite"
            style={{ flex: 1, paddingHorizontal: space.s }}
          >
            {outcome}
          </T>
        </View>
      ) : null}
    </TranscriptRowGroup>
  )
}

function NotedThread({
  row,
  chat,
  threads,
}: {
  row: ReturnType<typeof threadNotesView>['rows'][number]
  chat: Chat
  threads: ReturnType<typeof useNotedThreads>
}) {
  const say = useSay()
  const { undo, view } = row
  const project = useNoteProject(threads.threadOf(row.taskId), row.title, chat)
  return (
    <TranscriptRow
      label={`${row.title}, ${view.state}`}
      glyph={view.mark ? undefined : view.glyph}
      icon={view.mark ? <EventIcon mark={view.mark} /> : undefined}
      state={{ text: view.state, tone: view.tone }}
      title={row.title}
      note={view.note}
      aside={project}
      ongoing={view.ongoing}
      hint={row.openable ? say('Open thread') : undefined}
      onPress={row.openable ? () => threads.open(row.taskId) : undefined}
      actions={undo ? <UndoNote title={row.title} disabled={threads.viewer} undo={() => threads.undo(undo)} /> : null}
    />
  )
}
