import type { AgentEvent } from '../types'
import type { TranslationValues } from '../i18n'
import { ramuTool } from '@ramu/shared/chat/ramuTools'

/**
 * Which of the person's memory notes a turn used and changed, for the one quiet line at the end of the turn.
 *
 * A note counts as used only on evidence an agent leaves on purpose: it read the note with memory_read and then went on
 * working (a later call or reply), or it cited the note's id with the inline marker `[memory:<id>]` the memory protocol
 * asks for when an agent follows a pinned or listed note. A search alone is browsing, and text that merely resembles a
 * note proves nothing, so neither counts.
 */

/** The inline citation an agent writes when it follows a note. Ramu removes it from the reply and shows the line instead. */
const MARK = /\s?\[memory:([A-Za-z0-9][A-Za-z0-9_-]{5,99})\]/g
/** The start of a citation still arriving at the end of a streaming reply, hidden until it completes. */
const PARTIAL_MARK = /\s?\[(?:m(?:e(?:m(?:o(?:r(?:y(?::[A-Za-z0-9_-]{0,99})?)?)?)?)?)?)?$/

/** The note ids a reply cites, in order, each once. */
export function memoryMarks(text: string): string[] {
  return [...new Set([...text.matchAll(MARK)].map((match) => match[1]!))]
}

/** The reply as the person reads it: every citation removed, and one still arriving at its end held back. */
export function stripMemoryMarks(text: string): string {
  if (!text.includes('[')) return text
  return text.replace(MARK, '').replace(PARTIAL_MARK, '')
}

export interface MemoryNoteRef {
  id: string
  /** Known when the turn read or wrote the note; otherwise the line looks it up on the host. */
  title?: string
}

export interface SavedMemoryNote {
  id: string
  title: string
  /** A new note (Undo archives it) or an existing one rewritten (Undo restores its previous text). */
  change: 'added' | 'updated'
}

export interface TurnMemory {
  used: MemoryNoteRef[]
  saved: SavedMemoryNote[]
}

const NO_MEMORY: TurnMemory = { used: [], saved: [] }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const str = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined

const parsed = (text: string | undefined): unknown => {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * A tool result's JSON. A long result can be kept shortened, which breaks the JSON; its opening still names the note,
 * since every memory tool answers with the id and title first.
 */
function resultFields(result: string | undefined): Record<string, unknown> {
  if (!result) return {}
  const whole = parsed(result)
  if (whole !== undefined) return record(whole)
  const field = (name: string) =>
    new RegExp(`"${name}"\\s*:\\s*"((?:[^"\\\\]|\\\\.){1,400})"`).exec(result)?.[1]?.replace(/\\(.)/g, '$1')
  const id = field('id')
  const title = field('title')
  const action = field('action')
  return {
    ...(id ? { id } : {}),
    ...(title ? { title } : {}),
    ...(action ? { action, memory: { ...(id ? { id } : {}), ...(title ? { title } : {}) } } : {}),
  }
}

/**
 * What one turn's events show about memory. `resultOf` gives a call's result text, or undefined while it runs or when it
 * failed; a call that did not succeed counts for nothing.
 */
export function turnMemory(
  events: readonly AgentEvent[],
  resultOf: (toolUseId: string) => { text: string | undefined; failed: boolean } | undefined,
): TurnMemory {
  const used = new Map<string, MemoryNoteRef>()
  const saved = new Map<string, SavedMemoryNote>()
  const forgotten = new Set<string>()
  const titles = new Map<string, string>()
  // A note read waits for the agent to go on working before it counts as used.
  let read: MemoryNoteRef[] = []
  const use = (ref: MemoryNoteRef) => {
    const title = ref.title ?? titles.get(ref.id) ?? used.get(ref.id)?.title
    used.set(ref.id, { id: ref.id, ...(title ? { title } : {}) })
  }
  const actedOn = () => {
    read.forEach(use)
    read = []
  }
  for (const event of events) {
    if (event.kind === 'text') {
      const cited = memoryMarks(event.text)
      if (event.text.trim()) actedOn()
      cited.forEach((id) => use({ id }))
      continue
    }
    if (event.kind !== 'tool-use') continue
    actedOn()
    const call = ramuTool(event)
    if (!call?.name.startsWith('memory_')) continue
    const outcome = resultOf(event.toolUseId)
    if (!outcome || outcome.failed) continue
    const data = resultFields(outcome.text)
    const args = call.args
    switch (call.name) {
      case 'memory_read': {
        const id = str(data.id) ?? str(args.id)
        const title = str(data.title)
        if (!id) break
        if (title) titles.set(id, title)
        read.push({ id, ...(title ? { title } : {}) })
        break
      }
      case 'memory_search': {
        // What a search found is not used yet, but its titles name the notes the reply may cite.
        const hits = parsed(outcome.text)
        for (const hit of Array.isArray(hits) ? hits : []) {
          const id = str(record(hit).id)
          const title = str(record(hit).title)
          if (id && title) titles.set(id, title)
        }
        break
      }
      case 'memory_save': {
        const memory = record(data.memory)
        const id = str(memory.id)
        const title = str(memory.title) ?? str(args.title)
        const action = str(data.action)
        if (!id || !title || (action !== 'added' && action !== 'updated')) break
        titles.set(id, title)
        // A note made in this turn stays a new note however often the turn rewrites it.
        saved.set(id, { id, title, change: saved.get(id)?.change === 'added' ? 'added' : action })
        break
      }
      case 'memory_update': {
        const id = str(data.id) ?? str(args.id)
        const title = str(data.title) ?? str(args.title)
        if (!id || !title) break
        titles.set(id, title)
        saved.set(id, { id, title, change: saved.get(id)?.change === 'added' ? 'added' : 'updated' })
        break
      }
      case 'memory_forget': {
        const id = str(record(data).archived) ?? str(args.id)
        if (id) forgotten.add(id)
        break
      }
    }
  }
  for (const id of forgotten) {
    used.delete(id)
    saved.delete(id)
  }
  // A note the turn wrote is said once, on the saved line.
  for (const id of saved.keys()) used.delete(id)
  if (!used.size && !saved.size) return NO_MEMORY
  return {
    used: [...used.values()].map((ref) => {
      const title = ref.title ?? titles.get(ref.id)
      return { id: ref.id, ...(title ? { title } : {}) }
    }),
    saved: [...saved.values()],
  }
}

/** The line's words for the notes a turn used: the note itself when there is one, a count when there are several. */
export function usedLine(
  used: readonly MemoryNoteRef[],
  say: (text: string, values?: TranslationValues) => string,
): string {
  if (used.length === 1)
    return used[0]!.title ? say('Used your note: {0}', { 0: used[0]!.title }) : say('Used 1 of your notes')
  return say('Used {0} of your notes', { 0: used.length })
}

/** The line's words for the notes a turn saved or rewrote. */
export function savedLine(
  saved: readonly SavedMemoryNote[],
  say: (text: string, values?: TranslationValues) => string,
): string {
  if (saved.length === 1) return say('Saved to memory: {0}', { 0: saved[0]!.title })
  return say('Saved {0} notes to memory', { 0: saved.length })
}
