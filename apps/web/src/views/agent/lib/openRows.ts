import { createContext, useCallback, useContext, useRef, useState, useSyncExternalStore } from 'react'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import type { AgentEvent } from '@ramu/shared/types'
import { foldAll, keepsOpen, OpenMemory, type TurnMark } from '@ramu/shared/chat/openFolds'

/** The open disclosures of the conversation the transcript shows (see `OpenMemory`). */
export const OpenRows = createContext<OpenMemory | null>(null)

/** Finds an event's sequence on the host. */
export type SequenceLookup = Pick<ReadonlyMap<AgentEvent, number>, 'get'>

/**
 * Each event's sequence on the host, which names a thought for `OpenRows` however often it is read again. The
 * transcript provides one lookup for good (a row keeps its number), so rows reading it are not drawn again each time a
 * row is added.
 */
export const EventSequences = createContext<SequenceLookup | null>(null)

/** One lookup for good that reads the newest `sequences`, to provide as `EventSequences`. */
export function useSteadySequences(sequences: SequenceLookup): SequenceLookup {
  const latest = useRef(sequences)
  latest.current = sequences
  const [steady] = useState<SequenceLookup>(() => ({ get: (event) => latest.current.get(event) }))
  return steady
}

/** How many threads' open disclosures the window keeps; the one used longest ago goes first. */
const KEPT_THREADS = 200
const threads = new Map<string, OpenMemory>()

/**
 * The disclosures open in `thread`, kept while the window runs, so switching to another thread and back finds them as
 * they were left. Without a thread they last as long as the transcript showing them.
 */
export function rememberedRows(thread: string | undefined): OpenMemory {
  if (thread === undefined) return new OpenMemory()
  const memory = threads.get(thread) ?? new OpenMemory()
  threads.delete(thread)
  threads.set(thread, memory)
  if (threads.size > KEPT_THREADS) threads.delete(threads.keys().next().value!)
  return memory
}

const silent = () => () => {}

/** A disclosure's open state, remembered for the conversation under `key`; unnamed, it lives in the row alone. */
export function useRememberedOpen(key: string | undefined, initial = false): [boolean, (open: boolean) => void] {
  const memory = useContext(OpenRows)
  const shared = key !== undefined && memory !== null
  const [local, setLocal] = useState(initial)
  const read = () => (shared ? memory.get(key) : undefined)
  const remembered = useSyncExternalStore(shared ? memory.subscribe : silent, read, read)
  const setOpen = useCallback(
    (next: boolean) => {
      if (key !== undefined && memory) memory.set(key, next)
      else setLocal(next)
    },
    [key, memory],
  )
  return [shared ? (remembered ?? initial) : local, setOpen]
}

/** Whether `keepsOpen` holds, heard again whenever a disclosure in the conversation opens or closes. */
export function useKeptOpen(own: string | undefined, inside: readonly string[]) {
  const memory = useContext(OpenRows)
  const kept = () => keepsOpen(memory, own, inside)
  return useSyncExternalStore(memory ? memory.subscribe : silent, kept, kept)
}

/** The fold within the transcript that opens a thought, under its sequence on the host. */
export const thinkingKey = (event: AgentEvent, sequences: SequenceLookup | null) => {
  const seq = sequences?.get(event)
  return seq === undefined ? undefined : `thinking:${seq}`
}

/** The fold of a run of small event rows whose first is `block`. */
export const eventRunKey = (block: ChatBlock, sequences: SequenceLookup | null) =>
  `events:${(block.kind === 'event' && sequences?.get(block.event)) || ''}`

/** The names of the disclosures a step of a turn can be opened by: its call group, each call, a thought, a command. */
export function blockOpenKeys(block: ChatBlock, sequences: SequenceLookup | null): string[] {
  if (block.kind === 'tools')
    return [`tools:${block.tools[0]?.toolUseId ?? ''}`, ...block.tools.map((tool) => `tool:${tool.toolUseId}`)]
  const { event } = block
  if (event.kind === 'thinking') return [thinkingKey(event, sequences)].filter((key) => key !== undefined)
  if (event.kind === 'background-command-end') return [`command:${event.commandId}`]
  if (threadNoteOf(event)) return [eventRunKey(block, sequences)]
  return []
}

/** The name of the "Worked for" fold that starts at `block`, the first of the steps it folds. */
export const summaryKey = (block: ChatBlock, sequences: SequenceLookup) =>
  `summary:${block.kind === 'tools' ? `call:${block.tools[0]?.toolUseId ?? ''}` : `seq:${sequences.get(block.event) ?? ''}`}`

/** How the thread's newest turn stands, by the rule its row draws with (`TranscriptTurn`). */
export function newestTurnState(
  turn: { ended?: boolean; interrupted?: boolean; endedAt?: number },
  thread: { working: boolean; needsInput: boolean; stopped: boolean },
): TurnMark['state'] {
  if (!turn.ended && (thread.working || thread.needsInput)) return 'running'
  return turn.interrupted || thread.stopped || (!turn.ended && turn.endedAt !== undefined) ? 'stopped' : 'done'
}

/** Folds a turn again: its "Worked for" folds and every disclosure the person opened inside it. */
export function foldTurn(memory: OpenMemory, blocks: readonly ChatBlock[], sequences: SequenceLookup) {
  foldAll(
    memory,
    blocks.flatMap((block) => [summaryKey(block, sequences), ...blockOpenKeys(block, sequences)]),
  )
}

/** Opens a turn's "Worked for" folds, whichever of its steps one starts at. */
export function openTurn(memory: OpenMemory, blocks: readonly ChatBlock[], sequences: SequenceLookup) {
  for (const block of blocks) memory.set(summaryKey(block, sequences), true)
}
