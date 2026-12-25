// The phone's memory page: which notes a search finds, what an edit saves and which revisions can be restored. No React
// Native in here, so it is unit tested.
import { matchesWords, searchWords } from '@ramu/shared/listView'
import type { Memory, MemoryInput } from '@ramu/shared/types'

/** The host's limits on a note (memoryInputSchema), so the phone refuses before it sends. */
export const MEMORY_TITLE_MAX = 160
export const MEMORY_CONTENT_MAX = 4000

/** The kinds in the order the editor offers them, with their English labels to translate. */
export const MEMORY_KIND_LABELS: Record<Memory['kind'], string> = {
  user: 'About you',
  feedback: 'Feedback',
  project: 'Repository',
  reference: 'Reference',
}

/** Importance as the desktop offers it; 2 is kept only for a note that already has it. */
export const MEMORY_IMPORTANCE_LABELS: Record<number, string> = {
  1: 'Minor',
  3: 'Normal',
  4: 'Important',
  5: 'Essential',
}

/** The notes of one status the search finds, most important first, then by title. */
export function shownMemories(memories: readonly Memory[], query: string, archived: boolean): Memory[] {
  const words = searchWords(query)
  return memories
    .filter((memory) => (memory.status === 'archived') === archived)
    .filter((memory) => matchesWords(`${memory.title} ${memory.content} ${memory.tags.join(' ')}`, words))
    .sort((a, b) => b.importance - a.importance || a.title.localeCompare(b.title))
}

/** What the editor starts from: the note's own values, or a new note for every project. */
export function memoryDraft(memory?: Memory): MemoryInput {
  return memory
    ? {
        projectId: memory.projectId,
        kind: memory.kind,
        title: memory.title,
        content: memory.content,
        tags: memory.tags,
        importance: memory.importance,
        expiresAt: memory.expiresAt,
      }
    : { projectId: null, kind: 'user', title: '', content: '', tags: [], importance: 3, expiresAt: null }
}

/** Why the draft cannot be saved yet, as an English copy key; null once it can. */
export function memoryDraftProblem(draft: MemoryInput): string | null {
  if (!draft.title.trim()) return 'Give it a title'
  if (!draft.content.trim()) return 'Write what agents should remember'
  if (draft.title.trim().length > MEMORY_TITLE_MAX) return 'The title is too long'
  if (draft.content.trim().length > MEMORY_CONTENT_MAX) return 'The memory is too long'
  return null
}

/** The draft as the host takes it: trimmed, so a stray space never makes a second version. */
export const memoryInput = (draft: MemoryInput): MemoryInput => ({
  ...draft,
  title: draft.title.trim(),
  content: draft.content.trim(),
})

/** A saved note shown in place of the one it replaces, or added when it is new. */
export function withMemory(memories: readonly Memory[], saved: Memory): Memory[] {
  return memories.some((memory) => memory.id === saved.id)
    ? memories.map((memory) => (memory.id === saved.id ? saved : memory))
    : [...memories, saved]
}

/** The list without a note, shown at once while its delete goes to the host. */
export const withoutMemory = (memories: readonly Memory[], id: string): Memory[] =>
  memories.filter((memory) => memory.id !== id)

export type MemoryHistoryEntry = {
  action: string
  actor: string
  reason: string | null
  before: Partial<Memory> | null
  at: number
}

/**
 * A note's history newest first as the host keeps it, each with the index `memory.revert` takes and whether it holds
 * text to restore (a creation has none).
 */
export function memoryRevisions(history: readonly MemoryHistoryEntry[]) {
  return history.map((entry, index) => ({
    ...entry,
    index,
    restorable: !!entry.before?.title && !!entry.before.content,
  }))
}
