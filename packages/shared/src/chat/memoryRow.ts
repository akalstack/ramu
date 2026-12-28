import type { TranslationValues } from '../i18n'
import { fixesSkill, learningCounts, learningLine, type LearningCounts } from '@ramu/shared/learningReviews'
import type { LearningJob, Memory } from '../types'
import { usedLine, type SavedMemoryNote, type TurnMemory } from '@ramu/shared/chat/memoryUse'

type Say = (text: string, values?: TranslationValues) => string

/** One line of the opened row, with what its own action needs. */
export type MemoryRowItem =
  | { kind: 'saved'; id: string; title: string; change: SavedMemoryNote['change']; done: boolean }
  /** One review or in-use fix, which Undo takes back as a whole, so it is one line naming everything it saved. */
  | { kind: 'learned'; id: string; title: string; job: LearningJob; done: boolean }
  | { kind: 'used'; id: string; title: string; done: boolean }

export interface MemoryRow {
  /** What changed, or what was used when nothing did. */
  title: string
  /** The notes only used, said quietly beside what changed. */
  note?: string
  items: MemoryRowItem[]
}

/** A turn's reviews: those that saved something, for its memory row, and those that wait, each a row of its own. */
export function learnedInTurn(jobs: readonly LearningJob[]): { learned: LearningJob[]; waiting: LearningJob[] } {
  const learned: LearningJob[] = []
  const waiting: LearningJob[] = []
  for (const job of jobs) {
    const state = learningLine(job)?.state
    if (state) (state === 'proposed' ? waiting : learned).push(job)
  }
  return { learned, waiting }
}

/** The memory of work that reads as one, though it ended more than once: each note once, as saved before as used. */
export function joinTurnMemory(parts: readonly TurnMemory[]): TurnMemory {
  if (parts.length === 1) return parts[0]!
  const saved = new Map<string, SavedMemoryNote>()
  for (const note of parts.flatMap((part) => part.saved))
    saved.set(note.id, { ...note, change: saved.get(note.id)?.change === 'added' ? 'added' : note.change })
  const used = new Map<string, TurnMemory['used'][number]>()
  for (const note of parts.flatMap((part) => part.used))
    if (!saved.has(note.id) && !used.get(note.id)?.title) used.set(note.id, note)
  return { used: [...used.values()], saved: [...saved.values()] }
}

/**
 * The one row that says what a turn did with the person's memory: the notes it saved, what was learned from it, and the
 * notes it only used. Null when there is none of these. The title keeps saying what happened after an Undo, which its
 * own line reports, and adds "Undone" once nothing of it is left.
 */
export function memoryRow(
  {
    memory,
    learned,
    notes,
    done,
  }: {
    memory: TurnMemory
    /** The reviews that saved something (`learnedInTurn`). */
    learned: readonly LearningJob[]
    /** The host's notes once read, which give today's titles; the row reads well without them. */
    notes: readonly Memory[] | undefined
    /** The notes the person undid or marked from this row. */
    done: ReadonlySet<string>
  },
  say: Say,
): MemoryRow | null {
  const noteOf = (id: string) => notes?.find((note) => note.id === id)
  const saved = memory.saved.map((note): MemoryRowItem => {
    const now = noteOf(note.id)
    return {
      kind: 'saved',
      ...note,
      title: now?.title ?? note.title,
      // A note this turn added and the person has since archived is undone too, whichever device they did it from.
      done: done.has(note.id) || (note.change === 'added' && now?.status === 'archived'),
    }
  })
  const counts: LearningCounts = { notes: 0, newSkills: 0, updatedSkills: 0 }
  const reviews = learned.flatMap((job): MemoryRowItem[] => {
    const line = learningLine(job)
    if (!line || line.state === 'proposed') return []
    counts.notes += line.saved.notes
    counts.newSkills += line.saved.newSkills
    counts.updatedSkills += line.saved.updatedSkills
    const names = [
      ...(job.changes?.memories ?? []).map((note) => note.title),
      ...(job.changes?.skills ?? []).map((skill) => skill.name),
    ]
    return [{ kind: 'learned', id: job.id, title: names.join(', '), job, done: line.state === 'undone' }]
  })
  const usedNotes = memory.used.map((note) => ({ ...note, title: note.title ?? noteOf(note.id)?.title }))
  const used = usedNotes.map((note): MemoryRowItem => ({
    kind: 'used',
    id: note.id,
    title: note.title ?? (notes ? say('A note no longer in memory') : '…'),
    done: done.has(note.id),
  }))
  const changed = [...saved, ...reviews]
  if (!changed.length) return used.length ? { title: usedLine(usedNotes, say), items: used } : null
  const learnedCount = counts.notes + counts.newSkills + counts.updatedSkills
  const only = saved.length + learnedCount === 1 ? changed[0]! : null
  const what = only
    ? only.kind !== 'learned'
      ? say('Saved to memory: {0}', { 0: only.title })
      : fixesSkill(only.job)
        ? say('Skill fixed while in use: {0}', { 0: only.title })
        : say('Learned: {0}', { 0: only.title })
    : [
        saved.length === 1 ? say('Saved 1 note') : saved.length ? say('Saved {0} notes', { 0: saved.length }) : '',
        learnedCount ? say('Learned {0}', { 0: learningCounts(counts, say) }) : '',
      ]
        .filter(Boolean)
        .join(' · ')
  return {
    title: changed.every((item) => item.done) ? `${what} · ${say('Undone')}` : what,
    ...(used.length
      ? { note: used.length === 1 ? say('Used 1 note') : say('Used {0} notes', { 0: used.length }) }
      : {}),
    items: [...changed, ...used],
  }
}

/** The word that heads an item's line. */
export const memoryItemKind = (item: MemoryRowItem, say: Say): string =>
  item.kind === 'saved' ? say('Saved') : item.kind === 'learned' ? say('Learned') : say('Used')
