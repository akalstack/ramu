import type { AgentEvent, AgentTask, ThreadInputSummary } from '@ramu/shared/types'
import { turnStartedAt, turnSteps, type TurnStep } from '@ramu/shared/chat/agentActivity'
import { awaitedCommands, runningCommands } from '@ramu/shared/chat/helperPresentation'
import { inputSummary } from '@ramu/shared/chat/inputSummary'
import { automaticMessage, failedResult, TURN_OUTPUT_KINDS } from '@ramu/shared/chat/turnResult'
import { transcript } from './transcript'
import type { TranscriptItem } from './types'

// A long thread's transcript was rebuilt from every event on each live update, which kept a phone's JS thread busy and
// the open thread looking frozen. Rows before the last finished turn or two cannot change while new events only add to
// the current turn, so a build keeps those rows and rebuilds only the turns after a cut. The cut stays only while every
// event after it is one whose rows depend on its own turn (`TURN_LOCAL`); anything else, and any change to an event
// before the cut, rebuilds the whole transcript and finds a new cut.

/**
 * Kinds whose rows, and whose effect on other rows, stay within the turns after a cut. Requests and their answers,
 * goals, settings, helpers, cards, documents and deliveries update rows that came before them, so they are not here.
 */
const TURN_LOCAL: ReadonlySet<AgentEvent['kind']> = new Set<AgentEvent['kind']>([
  'user',
  'text',
  'thinking',
  'tool-use',
  'tool-result',
  'content',
  'result',
  'state',
  'plan',
  'error',
  'turn-diff',
  'queue',
  'usage',
  'title',
  'context',
  'compaction',
  'recovery',
  'routine',
  'thread-archived',
  'thread-done',
  'thread-room-started',
  'host-slept',
  'theme',
  'threads-started',
  'live',
  'pull-request-writes',
  'work-split',
  'review-draft',
  'recording',
  'settings-change',
  'tool-suggestion',
  'checkout-clash',
  'earlier-work',
  'background-terminal-stop',
  'continued',
])

/** A tail this long looks for a later cut, so the rebuilt part stays about a turn long. */
const RECUT_AFTER = 64

/** Where a build's rebuilt part starts. */
interface Cut {
  /** The first event rebuilt: the one after a result of the thread's own agent. */
  index: number
  /** How many rows come from the events before it. */
  rows: number
  /** Every tool call named before it, so an event after it that answers one of them rebuilds everything. */
  toolIds: Set<string>
}

/** The events the derived thread facts read, kept beside the build so each fact need not read the whole thread. */
interface FactsIndex {
  /** Events of helpers and the helpers themselves: all `latestTasks` reads. */
  helpers: AgentEvent[]
  /** Where each helper record is, for when helpers ended. */
  agents: number[]
  /** Requests for the person and their resolutions: all `inputSummary` reads. */
  requests: AgentEvent[]
  /** Where the thread's own goal saves are. */
  goals: number[]
  /** Where each goal was first saved, by goal id. */
  firstGoal: Map<string, number>
  /** The last message that starts a turn's clock: one from the person, or one with no time. -1 when there is none. */
  start: number
  /** Bumped when `helpers` or `requests` change, so their facts are read again only then. */
  version: number
}

/** What a thread's line, status and working sheet show besides its rows, read from the same events. */
interface ThreadFacts {
  turnStartedAt: number | null
  steps: TurnStep[]
  inputSummary: ThreadInputSummary | null
  commands: AgentTask[]
  awaited: AgentTask[]
}

/** A thread's transcript as last built, with what the next build needs to rebuild only what changed. */
export interface TranscriptBuild {
  /** The rows map it was built from: another map means the thread was read again. */
  readonly rows: ReadonlyMap<number, AgentEvent>
  readonly completeBlocksOnly: boolean
  /** The events in sequence order. A later build may change this array in place. */
  readonly events: AgentEvent[]
  readonly seqs: number[]
  readonly items: TranscriptItem[]
  readonly cut: Cut | null
  readonly index: FactsIndex
  /** The last facts read, kept while the events they read have not changed. */
  readonly facts?: {
    sessionId: string
    version: number
    value: Pick<ThreadFacts, 'inputSummary' | 'commands' | 'awaited'>
  }
}

const isEnd = (event: AgentEvent) => event.kind === 'result' && !event.agentId

/** An Interactive document's preview call updates the document's earlier row. */
const previewsDocument = (event: Extract<AgentEvent, { kind: 'tool-use' }>) =>
  event.name.includes('artifact_preview') ||
  (typeof event.input === 'string' && event.input.includes('artifact_preview'))

/** The tool call ids an event names. */
function toolIdsOf(event: AgentEvent): string | undefined {
  if (event.kind === 'tool-use' || event.kind === 'tool-result') return event.toolUseId
  if (event.kind === 'agent' || event.kind === 'permission-request') return event.toolUseId
  return undefined
}

/**
 * Whether the events from `from` build the same rows on their own as after the events before them: each is the thread's
 * own and of a turn-local kind, names no tool call from before, and no failed result there can echo a reply from before.
 */
function standsAlone(
  events: readonly AgentEvent[],
  from: number,
  before: ReadonlySet<string>,
  also?: ReadonlySet<string>,
) {
  // `failureEchoes` pairs a failed result with the reply before it until a message or another reply comes.
  let replied = false
  for (let index = from; index < events.length; index++) {
    const event = events[index]!
    if (event.agentId || !TURN_LOCAL.has(event.kind)) return false
    const id = toolIdsOf(event)
    if (id !== undefined && (before.has(id) || also?.has(id))) return false
    if (event.kind === 'tool-use' && previewsDocument(event)) return false
    if (event.kind === 'user' || event.kind === 'text') replied = true
    else if (!replied && failedResult(event)) return false
  }
  return true
}

/**
 * Whether what follows the result before `cut` already decided if that turn carried on (`resumedTurns`,
 * `goalCarriedOn`), so no later event can change that result's row.
 */
function decided(events: readonly AgentEvent[], cut: number): boolean {
  for (let index = cut; index < events.length; index++) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'result') return true
    if (event.kind === 'user' && !event.steered) {
      const continues = event.from?.kind === 'ramu' && event.from.continues === true
      if (!automaticMessage(event) || event.at !== undefined || continues) return true
    } else if ((TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work') && event.at !== undefined)
      return true
  }
  return false
}

/** Whether the rows built for the events from a cut are the last rows of the whole build, by id and kind. */
function endsWith(items: readonly TranscriptItem[], tail: readonly TranscriptItem[]) {
  const offset = items.length - tail.length
  if (offset < 0) return false
  return tail.every((item, at) => items[offset + at]!.id === item.id && items[offset + at]!.kind === item.kind)
}

/**
 * The latest cut after `lower` that the events allow, with the rows before it in `items`; null when there is none.
 * `known` holds the tool call ids before `lower`; at `lower` 0 the goal before the cut must not be active, since a goal
 * at work carries every later turn on.
 */
function findCut(
  events: readonly AgentEvent[],
  seqs: readonly number[],
  items: readonly TranscriptItem[],
  completeBlocksOnly: boolean,
  lower: number,
  known: Set<string>,
): Cut | null {
  let safe = events.length
  while (safe > lower && !events[safe - 1]!.agentId && TURN_LOCAL.has(events[safe - 1]!.kind)) safe--
  let at = -1
  for (let index = events.length - 2; index >= Math.max(safe, lower); index--)
    if (isEnd(events[index]!) && decided(events, index + 1)) {
      at = index + 1
      break
    }
  if (at < 0) return null
  if (lower === 0) {
    for (let index = safe - 1; index >= 0; index--) {
      const event = events[index]!
      if (event.kind !== 'goal' || event.agentId) continue
      if (event.goal?.status === 'active') return null
      break
    }
  }
  const added = new Set<string>()
  for (let index = lower; index < at; index++) {
    const id = toolIdsOf(events[index]!)
    if (id !== undefined) added.add(id)
  }
  if (!standsAlone(events, at, known, added)) return null
  const tail = transcript(events.slice(at), seqs.slice(at), completeBlocksOnly)
  if (!endsWith(items, tail)) return null
  for (const id of added) known.add(id)
  return { index: at, rows: items.length - tail.length, toolIds: known }
}

const indexed = (event: AgentEvent) =>
  !!event.agentId ||
  [
    'agent',
    'goal',
    'user',
    'request-resolved',
    'secret-request',
    'permission-request',
    'question',
    'elicitation',
  ].includes(event.kind)

function emptyIndex(version: number): FactsIndex {
  return { helpers: [], agents: [], requests: [], goals: [], firstGoal: new Map(), start: -1, version }
}

/** Adds the events from `from` to `index`. */
function extendIndex(index: FactsIndex, events: readonly AgentEvent[], from: number): void {
  for (let at = from; at < events.length; at++) {
    const event = events[at]!
    // `latestTasks` reads every helper record, and every event of a helper's own.
    if (event.agentId || event.kind === 'agent') {
      index.helpers.push(event)
      index.version++
      if (event.kind === 'agent') index.agents.push(at)
    }
    if (event.agentId && !event.requestSource) continue
    if (['request-resolved', 'secret-request', 'permission-request', 'question', 'elicitation'].includes(event.kind)) {
      index.requests.push(event)
      index.version++
    }
    if (event.agentId) continue
    if (event.kind === 'goal') {
      index.goals.push(at)
      const id = event.goal?.id
      if (id !== undefined && !index.firstGoal.has(id)) index.firstGoal.set(id, at)
    } else if (event.kind === 'user' && !event.steered && !(automaticMessage(event) && event.at !== undefined))
      index.start = at
  }
}

function buildAll(
  rows: ReadonlyMap<number, AgentEvent>,
  completeBlocksOnly: boolean,
  previous: TranscriptBuild | undefined,
): TranscriptBuild {
  const ordered = [...rows.entries()].sort((a, b) => a[0] - b[0])
  const events = ordered.map((entry) => entry[1])
  const seqs = ordered.map((entry) => entry[0])
  const items = transcript(events, seqs, completeBlocksOnly)
  const index = emptyIndex((previous?.index.version ?? 0) + 1)
  extendIndex(index, events, 0)
  return {
    rows,
    completeBlocksOnly,
    events,
    seqs,
    items,
    cut: findCut(events, seqs, items, completeBlocksOnly, 0, new Set()),
    index,
  }
}

/**
 * The transcript of `rows`, rebuilding only what changed since `previous` when `written` names every sequence number
 * written to `rows` since then (undefined when unknown). The result equals `transcript` of all the rows in order; this
 * consumes `previous`, which must not be used again.
 */
export function buildTranscript(
  previous: TranscriptBuild | undefined,
  rows: ReadonlyMap<number, AgentEvent>,
  written: ReadonlySet<number> | undefined,
  completeBlocksOnly: boolean,
): TranscriptBuild {
  const cut = previous?.cut
  if (!previous || !cut || !written || previous.rows !== rows || previous.completeBlocksOnly !== completeBlocksOnly)
    return buildAll(rows, completeBlocksOnly, previous)
  const { events, seqs } = previous
  const cutSeq = seqs[cut.index]!
  const lastSeq = seqs.at(-1)!
  const held = new Map<number, AgentEvent>()
  for (let at = cut.index; at < seqs.length; at++) held.set(seqs[at]!, events[at]!)
  const added: number[] = []
  let reindex = false
  for (const seq of written) {
    if (seq < cutSeq) return buildAll(rows, completeBlocksOnly, previous)
    const before = held.get(seq)
    if (before === undefined) {
      added.push(seq)
      if (seq < lastSeq) reindex = true
    } else if (before !== rows.get(seq) && (indexed(before) || indexed(rows.get(seq) ?? before))) reindex = true
  }
  added.sort((a, b) => a - b)
  const tailSeqs = seqs.slice(cut.index)
  const appended = !added.length || added[0]! > lastSeq
  const nextSeqs = appended ? tailSeqs.concat(added) : [...tailSeqs, ...added].sort((a, b) => a - b)
  if (rows.size !== cut.index + nextSeqs.length) return buildAll(rows, completeBlocksOnly, previous)
  const tail: AgentEvent[] = []
  for (const seq of nextSeqs) {
    const event = rows.get(seq)
    if (!event) return buildAll(rows, completeBlocksOnly, previous)
    tail.push(event)
  }
  // An event rewritten after the cut may no longer be the one that decided the turn before it.
  if (!standsAlone(tail, 0, cut.toolIds) || !decided(tail, 0)) return buildAll(rows, completeBlocksOnly, previous)
  const tailItems = transcript(tail, nextSeqs, completeBlocksOnly)
  // Consumed from here: the arrays are reused rather than copied, which would cost the whole thread each time.
  events.length = cut.index
  seqs.length = cut.index
  for (let at = 0; at < tail.length; at++) {
    events.push(tail[at]!)
    seqs.push(nextSeqs[at]!)
  }
  const items = previous.items.slice(0, cut.rows).concat(tailItems)
  let index = previous.index
  if (reindex) {
    index = emptyIndex(index.version + 1)
    extendIndex(index, events, 0)
  } else extendIndex(index, events, events.length - added.length)
  const later =
    tail.length >= RECUT_AFTER ? findCut(events, seqs, items, completeBlocksOnly, cut.index, cut.toolIds) : null
  return {
    rows,
    completeBlocksOnly,
    events,
    seqs,
    items,
    cut: later ?? cut,
    index,
    ...(previous.facts ? { facts: previous.facts } : {}),
  }
}

/** The build with `items` as its rows: the same rows, as the objects already on screen, so the next build keeps them. */
export const withItems = (build: TranscriptBuild, items: TranscriptItem[]): TranscriptBuild =>
  items === build.items ? build : { ...build, items }

/**
 * When the work now running began (`turnStartedAt`), reading only from the last message that starts the clock: the
 * goal saves and helper ends before it that the reading depends on stand in for the rest of the thread.
 */
function startedAt(build: TranscriptBuild): number | null {
  const { events, index } = build
  const start = index.start
  if (start <= 0) return turnStartedAt(events)
  const context: AgentEvent[] = []
  const latest = index.goals.at(-1)
  const latestGoal = latest === undefined ? undefined : events[latest]
  const id = latestGoal?.kind === 'goal' ? latestGoal.goal?.id : undefined
  const first = id === undefined ? undefined : index.firstGoal.get(id)
  if (first !== undefined && first < start) context.push(events[first]!)
  const before = index.goals.findLast((at) => at < start)
  if (before !== undefined && before !== first) context.push(events[before]!)
  for (const at of index.agents) {
    const event = events[at]!
    if (at < start && event.kind === 'agent' && event.endedAt !== undefined) context.push(event)
  }
  for (let at = start; at < events.length; at++) context.push(events[at]!)
  return turnStartedAt(context)
}

/** The thread facts its row and status show, read from the build; each is what reading all its events gives. */
export function threadFacts(build: TranscriptBuild, sessionId: string): { build: TranscriptBuild; facts: ThreadFacts } {
  const { index } = build
  const known = build.facts
  const value =
    known && known.sessionId === sessionId && known.version === index.version
      ? known.value
      : {
          inputSummary: inputSummary(index.requests, sessionId),
          commands: runningCommands(index.helpers),
          awaited: awaitedCommands(index.helpers),
        }
  return {
    build: value === known?.value ? build : { ...build, facts: { sessionId, version: index.version, value } },
    facts: { ...value, turnStartedAt: startedAt(build), steps: turnSteps(build.events) },
  }
}
