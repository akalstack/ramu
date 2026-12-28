import { isScriptFile, type SkillTextFile } from '@ramu/shared/skillBundle'
import type { TranslationValues } from './i18n'
import type { LearningJob } from './types'

type Say = (text: string, values?: TranslationValues) => string

/** How many notes and skills one side of a review holds. */
export interface LearningCounts {
  notes: number
  newSkills: number
  updatedSkills: number
}

/**
 * What was learned means to the person, for the row under the turn it comes from and for Needs you → Learned:
 * - `proposed`: nothing saved yet, waiting for Apply (Ask me first).
 * - `saved`: saved, with Undo.
 * - `undone`: taken back.
 */
export interface LearningLine {
  state: 'proposed' | 'saved' | 'undone'
  saved: LearningCounts
  waiting: LearningCounts
}

const EMPTY: LearningCounts = { notes: 0, newSkills: 0, updatedSkills: 0 }
const total = (counts: LearningCounts) => counts.notes + counts.newSkills + counts.updatedSkills

/** What a review would write, for its details. */
export interface LearningProposal {
  memories: { title: string; content: string; reason: string }[]
  skills: {
    id?: string
    name: string
    content: string
    reason: string
    files?: SkillTextFile[]
    removeFiles?: string[]
  }[]
  archive: { id: string; absorbedInto: string; reason: string }[]
}

/** A note split into several, as a review stores it. */
interface StoredSplit {
  notes?: { title: string; content: string }[]
  reason?: string
}

/**
 * A stored proposal, or null when it cannot be read; missing lists read as empty. Each part of a note the review
 * splits is listed as a note of its own, since that is what it saves.
 */
export function readLearningProposal(text: string | null): LearningProposal | null {
  if (!text) return null
  try {
    const value = JSON.parse(text) as Partial<LearningProposal> & { split?: StoredSplit[] }
    const parts = (Array.isArray(value.split) ? value.split : []).flatMap((op) =>
      Array.isArray(op?.notes)
        ? op.notes.map((note) => ({ title: note.title, content: note.content, reason: op.reason ?? '' }))
        : [],
    )
    return {
      memories: [...(Array.isArray(value.memories) ? value.memories : []), ...parts],
      skills: Array.isArray(value.skills) ? value.skills : [],
      archive: Array.isArray(value.archive) ? value.archive : [],
    }
  } catch {
    return null
  }
}

/** Whether applying a review would write a program, which the person reads first. */
export const writesScripts = (text: string | null) =>
  !!readLearningProposal(text)?.skills.some((skill) =>
    skill?.files?.some((file) => isScriptFile(file.path, file.content)),
  )

/** What a stored proposal would save; unreadable text counts as nothing. */
function proposed(text: string | null): LearningCounts {
  const value = readLearningProposal(text)
  if (!value) return EMPTY
  return {
    notes: value.memories.length,
    newSkills: value.skills.filter((skill) => !skill?.id).length,
    updatedSkills: value.skills.filter((skill) => skill?.id).length + value.archive.length,
  }
}

/** The line for one review, or null when it has nothing to show (queued, running, failed, or a checkpoint only). */
export function learningLine(job: LearningJob): LearningLine | null {
  const changes = job.changes
  const saved: LearningCounts = changes
    ? {
        notes: changes.memories.length,
        newSkills: changes.skills.filter((skill) => skill.before === null).length,
        updatedSkills: changes.skills.filter((skill) => skill.before !== null).length,
      }
    : EMPTY
  if (job.status === 'undone') return total(saved) ? { state: 'undone', saved, waiting: EMPTY } : null
  if (job.status === 'pending') {
    const waiting = proposed(job.proposal)
    return total(waiting) ? { state: 'proposed', saved, waiting } : null
  }
  return job.status === 'applied' && total(saved) ? { state: 'saved', saved, waiting: EMPTY } : null
}

/** Whether an agent corrected a skill while it worked, rather than saving a new one. */
export const fixesSkill = (job: LearningJob) => !!job.inUse && Object.keys(job.skillVersions ?? {}).length > 0

/** What waits for the person, newest first: what Needs you → Learned lists and counts. */
export function waitingReviews(jobs: LearningJob[]): LearningJob[] {
  return jobs
    .filter((job) => job.status === 'pending' && total(proposed(job.proposal)) > 0)
    .sort((a, b) => b.createdAt - a.createdAt)
}

/**
 * What was learned from one turn (`sequences`, its events' numbers): the skills agents saved or fixed during it, oldest
 * first, then the reviews Ramu once made of finished turns, each of which names the result it learned from. One whose
 * events are gone (the conversation was cleared) or not read yet is in none.
 */
export function reviewsForTurn(jobs: LearningJob[], sessionId: string, sequences: readonly number[]): LearningJob[] {
  const own = jobs.filter((job) => job.sessionId === sessionId && job.seq > 0)
  if (!own.length || !sequences.length) return []
  const held = new Set(sequences)
  const first = sequences.reduce((a, b) => Math.min(a, b))
  const last = sequences.reduce((a, b) => Math.max(a, b))
  const inOrder = (a: LearningJob, b: LearningJob) => a.seq - b.seq
  return [
    ...own.filter((job) => job.inUse && job.seq >= first && job.seq <= last).sort(inOrder),
    ...own.filter((job) => !job.inUse && held.has(job.seq)).sort(inOrder),
  ]
}

/** "2 notes, 1 new skill, 1 updated skill", leaving out what is zero. */
export function learningCounts(counts: LearningCounts, say: Say): string {
  const { notes, newSkills, updatedSkills } = counts
  return [
    notes === 1 ? say('1 note') : notes ? say('{0} notes', { 0: notes }) : '',
    newSkills === 1 ? say('1 new skill') : newSkills ? say('{0} new skills', { 0: newSkills }) : '',
    updatedSkills === 1 ? say('1 updated skill') : updatedSkills ? say('{0} updated skills', { 0: updatedSkills }) : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/** The words of a review that waits for the person: "Ramu can save 1 new skill". */
export const suggestionText = (line: LearningLine, say: Say): string =>
  say('Ramu can save {0}', { 0: learningCounts(line.waiting, say) })

/** What Undo reports, with how many items it left alone because they changed after the review saved them. */
export function undoneText(kept: number, say: Say): string {
  if (!kept) return say('Undone')
  return kept === 1
    ? say('Undone. 1 item changed since, so it was kept.')
    : say('Undone. {0} items changed since, so they were kept.', { 0: kept })
}
