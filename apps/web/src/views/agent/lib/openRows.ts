import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChatBlock } from '@ramu/shared/chat/chatFolding'
import { dividerEvent } from '@ramu/shared/chat/threadDivider'
import { threadNoteOf } from '@ramu/shared/chat/threadNotes'
import type { AgentEvent } from '@ramu/shared/types'
import type { ToolUse } from '../types'
import { keepsOpen, openByAnyName, OpenMemories, OpenMemory, type Inside } from '@ramu/shared/chat/openFolds'
import { deviceStorage } from '../../../deviceStorage'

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

/** Every thread's disclosures, with what the person opened or closed kept on this device. */
const threads = new OpenMemories({
  read: () => deviceStorage.getItem('ramu.transcript-folds'),
  write: (value) => deviceStorage.setItem('ramu.transcript-folds', value),
})

/**
 * The disclosures of `thread`, as they were left before switching to another thread or closing the app. Without a
 * thread they last as long as the transcript showing them.
 */
export const rememberedRows = (thread: string | undefined): OpenMemory =>
  thread === undefined ? new OpenMemory() : threads.of(thread)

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

/**
 * A fold Ramu closes by itself, known by any of `names` (see `openByAnyName`): open as the person left it, or while
 * something `inside` it is open (`keepsOpen`). Once held open that way it stays so when that is closed again. `before` are
 * names it may have gone by earlier, read while it has no choice under its own.
 */
export function useFold(
  names: readonly string[],
  inside: readonly Inside[],
  before: readonly string[] = [],
): [boolean, (open: boolean) => void] {
  const memory = useContext(OpenRows)
  const [local, setLocal] = useState(false)
  const subscribe = memory ? memory.subscribe : silent
  const left = () => openByAnyName(memory, names) ?? openByAnyName(memory, before)
  const chosen = useSyncExternalStore(subscribe, left, left)
  const held = () => keepsOpen(memory, names, inside)
  const kept = useSyncExternalStore(subscribe, held, held)
  useEffect(() => {
    if (!memory || !names.length) return
    // A step that joined since goes by the choice too, whichever of the names the fold keeps.
    if (chosen !== undefined && [...names, ...before].some((name) => memory.has(name))) memory.set(names, chosen)
    else if (kept) memory.openByItself(names[0]!)
  })
  return [
    memory && names.length ? (chosen ?? kept) : local,
    (next) => (memory && names.length ? memory.set(names, next) : setLocal(next)),
  ]
}

/** The fold within the transcript that opens a thought, under its sequence on the host. */
export const thinkingKey = (event: AgentEvent, sequences: SequenceLookup | null) => {
  const seq = sequences?.get(event)
  return seq === undefined ? undefined : `thinking:${seq}`
}

/** The fold of a run of small event rows whose first is `block`. */
export const eventRunKey = (block: ChatBlock, sequences: SequenceLookup | null) =>
  `events:${(block.kind === 'event' ? sequences?.get(block.event) : undefined) ?? ''}`

/** How many of a run's calls name it: enough to know it again when its first calls failed and stand apart. */
const RUN_NAMES = 12

/** The names of a run of calls. */
export const runNames = (tools: readonly ToolUse[]) =>
  tools.slice(0, RUN_NAMES).map((tool) => `tools:${tool.toolUseId}`)

/** The names of the disclosures a step of a turn can be opened by. */
export function blockOpenKeys(block: ChatBlock, sequences: SequenceLookup | null): Inside[] {
  if (block.kind === 'tools')
    return [{ names: runNames(block.tools), inside: block.tools.map((tool) => `tool:${tool.toolUseId}`) }]
  const { event } = block
  if (threadNoteOf(event) || dividerEvent(event)) return [eventRunKey(block, sequences)]
  switch (event.kind) {
    case 'thinking':
      return [thinkingKey(event, sequences)].filter((key) => key !== undefined)
    case 'background-command-end':
      return [`command:${event.commandId}`]
    case 'earlier-work':
      return [`work:${event.from}`]
    case 'plan':
      return [`plan:${event.messageId}`]
    case 'agent':
      return [agentsKey(event.agentId)]
    case 'permission-request':
      return [`approval:${event.requestId}`, `question:${event.requestId}`]
    case 'elicitation':
      return [`elicitation:${event.requestId}`]
    case 'secret-request':
      return [`secret:${event.requestId}`]
    default:
      return []
  }
}

/** The name of a row of sub-agents started together, after the first of them. */
export const agentsKey = (firstAgentId: string) => `agents:${firstAgentId}`

/** The name of the "Worked for" fold that starts at `block`, the first of the steps it folds. */
export const summaryKey = (block: ChatBlock, sequences: SequenceLookup) =>
  `summary:${block.kind === 'tools' ? `call:${block.tools[0]?.toolUseId ?? ''}` : `seq:${sequences.get(block.event) ?? ''}`}`

/** The fold of a running turn's older steps, the first of which is `block`. */
export const earlierKey = (block: ChatBlock, sequences: SequenceLookup) => `earlier:${summaryKey(block, sequences)}`

/**
 * The names of the one line of a turn while tool calls are hidden, from its first step to long after its end. `key` is
 * after the message that started the turn. A turn whose start is not here yet goes by its first step, and so did every
 * turn in older versions, so `before` names each step: whichever was first then, the line stays as the person left it.
 */
export function hiddenTurnNames(
  turn: { user: ChatBlock | null; items: readonly ChatBlock[] },
  sequences: SequenceLookup,
): { key: string | undefined; before: string[] } {
  const nameOf = (block: ChatBlock) => `turn-${summaryKey(block, sequences)}`
  const own = turn.user?.kind === 'event' && sequences.get(turn.user.event) !== undefined ? turn.user : turn.items[0]
  return { key: own && nameOf(own), before: turn.items.map(nameOf) }
}
