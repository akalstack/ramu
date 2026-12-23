import { useRef, useState } from 'react'
import { EVENT_MARKS } from '@ramu/shared/chat/eventMarks'
import { leadProvider, threadNote, type ThreadNoteEvent } from '@ramu/shared/chat/threadCard'
import { threadNotesView, undoneNotesText, undoThreadNotes, type ThreadNoteRow } from '@ramu/shared/chat/threadNotes'
import { providerName } from '@ramu/shared/providers/providers'
import { Button } from '@/components/desktop-button'
import { EventIcon } from '../../../chat/EventIcon'
import { notifyError } from '../../../chat/Notifications'
import { ThreadPlaceLine } from '../../../chat/ThreadPlaceLine'
import { TONE, TranscriptRow, TranscriptRowGroup } from '../../../chat/TranscriptRow'
import { useHostWriteAccess } from '../../../composer/useHostWriteAccess'
import { t, useLanguage } from '../../../i18n'
import { errorText } from '../../../lib/errors'
import { useHost } from '../../../workspace/HostProvider'
import { useWorkspace } from '../../../workspace/workspace'
import { useThreadPlace } from './StartedThreads'

/** Takes back a thread marked done or archived, as the sidebar does. One that waits for its turn stays open. */
function useUndoNote() {
  const { invoke } = useHost()
  return (event: ThreadNoteEvent) =>
    invoke(event.kind === 'thread-done' ? 'tasks.done' : 'tasks.archive', event.taskId, false)
}

function UndoNote({ event, title, onUndone }: { event: ThreadNoteEvent; title: string; onUndone?: () => void }) {
  const undoNote = useUndoNote()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const undo = () => {
    if (!canWrite()) return
    setBusy(true)
    void undoNote(event)
      .then(onUndone)
      .catch((error) => notifyError(errorText(error), t('Undo')))
      .finally(() => setBusy(false))
  }
  return (
    <Button
      variant="ghost"
      size="xs"
      className="font-normal text-muted-foreground"
      disabled={busy || viewOnly}
      aria-label={`${t('Undo')}: ${title}`}
      onClick={undo}
    >
      {t('Undo')}
    </Button>
  )
}

/** The thread's project beside its title, where it is not the one being read. */
function NoteProject({ taskId, title }: { taskId: string; title: string }) {
  const task = useWorkspace().task(taskId)
  const { place, project } = useThreadPlace({ task, name: title })
  return <ThreadPlaceLine place={place} project={project} />
}

/**
 * What happened to threads (an agent marked one done, Ramu archived one, one started after waiting for room), told in
 * one line. About a single thread it says what happened and then the title, which opens it. Several back to back are
 * counted in that same line, which opens to a row each saying how the thread stands now; closed, it still says how many
 * need the person or failed.
 */
export function ThreadNotes({ notes, memoryKey }: { notes: readonly ThreadNoteEvent[]; memoryKey: string }) {
  return new Set(notes.map((note) => note.taskId)).size > 1 ? (
    <NotesGroup notes={notes} memoryKey={memoryKey} />
  ) : (
    <NoteRow event={notes.at(-1)!} />
  )
}

function NoteRow({ event }: { event: ThreadNoteEvent }) {
  useLanguage()
  const ws = useWorkspace()
  const [undone, setUndone] = useState(false)
  const task = ws.task(event.taskId)
  const note = threadNote(event, task, undone)
  const title = task?.title || event.title
  const provider = leadProvider(task)
  return (
    <TranscriptRow
      label={t(note.text, { ...note.values, 0: title })}
      role="note"
      icon={<EventIcon mark={note.kind} />}
      lead={t(EVENT_MARKS[note.kind].label)}
      title={title}
      titleText={[title, provider && providerName(provider)].filter(Boolean).join(' · ')}
      note={<NoteProject taskId={event.taskId} title={title} />}
      actions={note.undoable && <UndoNote event={event} title={title} onUndone={() => setUndone(true)} />}
      onPress={task ? () => ws.openTask(task.id) : undefined}
      data-thread-note={note.kind}
    />
  )
}

function NotesGroup({ notes, memoryKey }: { notes: readonly ThreadNoteEvent[]; memoryKey: string }) {
  useLanguage()
  const ws = useWorkspace()
  // Undo all reads each thread as it is when its turn comes, not as it was when the button was pressed.
  const tasks = useRef(ws)
  tasks.current = ws
  const taskOf = (taskId: string) => {
    const task = tasks.current.task(taskId)
    return task && { task, goal: task.goalState }
  }
  const view = threadNotesView(notes, taskOf, t)
  return (
    <TranscriptRowGroup
      label={[view.title, ...view.flags.map((flag) => flag.text)].join(', ')}
      icon={<EventIcon mark={view.mark} />}
      title={view.title}
      aside={
        view.flags.length > 0 &&
        view.flags.map((flag) => (
          <span key={flag.tone} className={TONE[flag.tone]}>
            {flag.text}
          </span>
        ))
      }
      folds={{ memoryKey, holds: view.rows.map((row) => [row.title, row.view.state]) }}
      data-thread-notes=""
    >
      {view.rows.map((row) => (
        <TranscriptRow
          key={row.taskId}
          label={`${row.title}: ${row.view.state}`}
          glyph={row.view.mark ? undefined : row.view.glyph}
          icon={row.view.mark && <EventIcon mark={row.view.mark} />}
          state={{ text: row.view.state, tone: row.view.tone }}
          title={row.title}
          note={row.view.note ?? <NoteProject taskId={row.taskId} title={row.title} />}
          ongoing={row.view.ongoing}
          actions={row.undo && <UndoNote event={row.undo} title={row.title} />}
          onPress={row.openable ? () => ws.openTask(row.taskId) : undefined}
          data-thread-note-row=""
        />
      ))}
      <UndoAll notes={notes} rows={view.rows} taskOf={taskOf} />
    </TranscriptRowGroup>
  )
}

/** Under the open list: takes back every line that still can be, then says what it left and why. */
function UndoAll({
  notes,
  rows,
  taskOf,
}: {
  notes: readonly ThreadNoteEvent[]
  rows: readonly ThreadNoteRow[]
  taskOf: Parameters<typeof undoThreadNotes>[1]
}) {
  const undoNote = useUndoNote()
  const { canWrite, viewOnly } = useHostWriteAccess()
  const [busy, setBusy] = useState(false)
  const [outcome, setOutcome] = useState('')
  const offered = rows.filter((row) => row.undo).length > 1
  if (!offered && !busy && !outcome) return null
  const undoAll = () => {
    if (!canWrite()) return
    setBusy(true)
    setOutcome('')
    void undoThreadNotes(notes, taskOf, undoNote)
      .then((result) => setOutcome(undoneNotesText(result, t)))
      .finally(() => setBusy(false))
  }
  return (
    <div className="flex min-h-7 min-w-0 items-center gap-2 pl-6 text-caption text-muted-foreground">
      {(offered || busy) && (
        <Button
          variant="ghost"
          size="xs"
          className="font-normal text-muted-foreground"
          disabled={busy || viewOnly}
          onClick={undoAll}
          data-undo-all=""
        >
          {t('Undo all')}
        </Button>
      )}
      <span role="status" className="min-w-0 pl-2 [overflow-wrap:anywhere]">
        {outcome}
      </span>
    </div>
  )
}
