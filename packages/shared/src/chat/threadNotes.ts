// Lines about threads that come back to back, read as one: what the row says closed, and one row per thread opened. The
// same on the desktop and the phone, and worked out when drawing, so conversations saved before read the same way.
import type { AgentEvent, Task } from '../types'
import type { TranslationValues } from '../i18n'
import { EVENT_MARKS } from './eventMarks'
import { threadNote, type ThreadNoteEvent, type ThreadNoteKind } from './threadCard'
import type { LifecycleGoal } from './threadLifecycle'
import type { ReportTone } from './threadReport'
import { threadRowView, type ThreadRowView } from './threadRowView'

type Say = (text: string, values?: TranslationValues) => string
type LiveTask = NonNullable<Parameters<typeof threadRowView>[0]['task']> & Pick<Task, 'status' | 'doneAt' | 'title'>

const KINDS = new Set<AgentEvent['kind']>(['thread-room-started', 'thread-done', 'thread-archived'])

/** The event as a line about a thread, or null when it is anything else. */
export const threadNoteOf = (event: AgentEvent): ThreadNoteEvent | null =>
  KINDS.has(event.kind) ? (event as ThreadNoteEvent) : null

/** The first count names what is counted; the ones after it leave that out. */
const COUNTS: Record<ThreadNoteKind, { one: string; many: string; more: string }> = {
  started: { one: '1 thread started', many: '{0} threads started', more: '{0} started' },
  done: { one: '1 thread marked done', many: '{0} threads marked done', more: '{0} marked done' },
  ending: {
    one: '1 thread done after this turn',
    many: '{0} threads done after this turn',
    more: '{0} done after this turn',
  },
  archived: { one: '1 thread archived', many: '{0} threads archived', more: '{0} archived' },
  kept: { one: '1 thread kept open', many: '{0} threads kept open', more: '{0} kept open' },
}

export interface ThreadNoteRow {
  taskId: string
  title: string
  /** How the thread stands now; what happened to it where this host no longer has it. */
  view: Pick<ThreadRowView, 'glyph' | 'mark' | 'state' | 'tone' | 'ongoing' | 'note'>
  /** The thread is on this host, so its row opens it. */
  openable: boolean
  /** The newest line about it that can still be undone. */
  undo?: ThreadNoteEvent
  /** It moved on since the line was written, so undoing the line no longer applies. */
  changed?: true
}

export interface ThreadNotesView {
  /** What happened, counted: "6 threads started, 2 marked done". */
  title: string
  /** The mark of what the title names first. */
  mark: ThreadNoteKind
  /** What a closed row must not hide: threads that need the person, then those that failed. */
  flags: { text: string; tone: ReportTone }[]
  rows: ThreadNoteRow[]
}

/** What a run of lines about threads says, from how each thread stands now. */
export function threadNotesView(
  notes: readonly ThreadNoteEvent[],
  taskOf: (taskId: string) => { task: LiveTask; goal?: LifecycleGoal | null } | undefined,
  say: Say,
): ThreadNotesView {
  const counted = new Map<ThreadNoteKind, Set<string>>()
  const rows = new Map<string, ThreadNoteRow>()
  for (const event of notes) {
    const live = taskOf(event.taskId)
    const note = threadNote(event, live?.task)
    counted.set(note.kind, (counted.get(note.kind) ?? new Set()).add(event.taskId))
    const undo = note.undoable ? event : rows.get(event.taskId)?.undo
    rows.set(event.taskId, {
      taskId: event.taskId,
      title: live?.task.title || event.title,
      view: live
        ? threadRowView({ task: live.task, goal: live.goal }, say)
        : { glyph: 'idle', state: say(EVENT_MARKS[note.kind].label), tone: 'muted', ongoing: false },
      openable: !!live,
      ...(undo ? { undo } : {}),
      ...(note.changed && !undo ? { changed: true } : {}),
    })
  }
  const kinds = (Object.keys(COUNTS) as ThreadNoteKind[]).filter((kind) => counted.has(kind))
  const title = kinds
    .map((kind, index) => {
      const words = COUNTS[kind]
      const count = counted.get(kind)!.size
      return say(index ? words.more : count === 1 ? words.one : words.many, { 0: String(count) })
    })
    .join(', ')
  const all = [...rows.values()]
  const needing = all.filter((row) => row.view.glyph === 'needs-you').length
  const failed = all.filter((row) => row.view.glyph === 'failed').length
  return {
    title,
    mark: kinds[0]!,
    flags: [
      ...(needing
        ? [{ text: say(needing === 1 ? '1 needs you' : '{0} need you', { 0: String(needing) }), tone: 'warn' as const }]
        : []),
      ...(failed ? [{ text: say('{0} failed', { 0: String(failed) }), tone: 'bad' as const }] : []),
    ],
    rows: all,
  }
}

/** What Undo all came to: how many it took back, and the threads it left with why. */
export interface UndoneNotes {
  undone: number
  left: { title: string; error?: string }[]
}

/**
 * Takes back every line that still can be. Each thread is read again as it stands when its turn comes, since some may
 * have moved on after the list was drawn; one refused or changed leaves the others undone and is named in `left`.
 */
export async function undoThreadNotes(
  notes: readonly ThreadNoteEvent[],
  taskOf: Parameters<typeof threadNotesView>[1],
  undo: (event: ThreadNoteEvent) => Promise<unknown>,
): Promise<UndoneNotes> {
  const result: UndoneNotes = { undone: 0, left: [] }
  const rows = () => threadNotesView(notes, taskOf, (text) => text).rows
  for (const { taskId } of rows()) {
    const row = rows().find((each) => each.taskId === taskId)!
    if (row.changed) result.left.push({ title: row.title })
    if (!row.undo) continue
    try {
      await undo(row.undo)
      result.undone += 1
    } catch (error) {
      result.left.push({ title: row.title, error: error instanceof Error ? error.message : String(error) })
    }
  }
  return result
}

/** Undo all's outcome in one line: "Undid 8. Changed since, so left as they are: Plan, Fix login". */
export function undoneNotesText({ undone, left }: UndoneNotes, say: Say): string {
  const changed = left.filter((each) => each.error === undefined).map((each) => each.title)
  const refused = left.flatMap((each) => (each.error === undefined ? [] : [`${each.title} (${each.error})`]))
  return [
    undone ? say('Undid {0}.', { 0: String(undone) }) : '',
    changed.length ? say('Changed since, so left as is: {0}.', { 0: changed.join(', ') }) : '',
    refused.length ? say('Could not undo: {0}.', { 0: refused.join(', ') }) : '',
  ]
    .filter(Boolean)
    .join(' ')
}
