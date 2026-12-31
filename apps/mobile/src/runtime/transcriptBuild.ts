import type { AgentEvent, AgentTask, ThreadInputSummary } from '@ramu/shared/types'
import { isResumePrompt } from '@ramu/shared/chat/visibleMessage'
import { turnStartedAt, turnSteps, type TurnStep } from '@ramu/shared/chat/agentActivity'
import { latestTasks } from '@ramu/shared/chat/agentTasks'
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
//
// A sub-agent's own events make no rows of their own: they reach the transcript only through its row in the agents
// card, as its log and its report. An update made only of those (and of its progress records) replaces that one row
// and rebuilds nothing else, wherever the helper started; mixed with the thread's own events it rebuilds the turns after
// the cut and that row. A helper's first record, a new end time (which can carry an earlier turn on) and anything a
// helper does that the thread's own rows read (requests, documents, limits) still rebuild as before.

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
  'subagent-held',
  'queue-resumed',
  'queue-sent',
  'queue-changed',
  'claude-token-held',
  'host-slept',
  'turn-pause',
  'theme',
  'threads-started',
  'pull-request-writes',
  'work-split',
  'review-draft',
  'recording',
  'settings-change',
  'repository-rename',
  'tool-suggestion',
  'checkout-clash',
  'worktree-restored',
  'project-context',
  'project-started',
  'files-sent',
  'project-chosen',
  'earlier-work',
  'background-terminal-stop',
  'continued',
])

/**
 * Kinds of a helper's own events that reach the transcript only through its row: the thread-wide readings of requests,
 * goals, documents, deliveries and limits read other kinds, and every other reading skips helpers' events.
 */
const HELPER_OWN: ReadonlySet<AgentEvent['kind']> = new Set<AgentEvent['kind']>([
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
  'usage',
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
  /** Every helper with an event before it: its row is among the rows kept, so its records after the cut are left out. */
  agents: Set<string>
}

/** One helper's events, which are all its row reads. */
interface Lane {
  /** Its `agent` records, in order. */
  records: AgentEvent[]
  /** Its own events, in order. */
  own: AgentEvent[]
  /** The end times its records name: `resumedTurns` reads each when deciding whether a turn carried on. */
  ends: Set<number>
  /** Whether every record names the call, kind and recovery of the first, which place its row and hide its call. */
  uniform: boolean
}

/** Whether a helper record places its row and hides its call as `first` does. */
const sameLaunch = (record: AgentEvent, first: AgentEvent | undefined) =>
  record.kind === 'agent' &&
  first?.kind === 'agent' &&
  record.toolUseId === first.toolUseId &&
  record.taskType === first.taskType &&
  record.recovered === first.recovered

/**
 * Whether a record of a helper that started before a cut changes nothing the turns after it show: progress with no end
 * time, from a helper whose records all place its row alike. Its row is replaced; the rows after the cut leave it out.
 */
const progressOnly = (record: Extract<AgentEvent, { kind: 'agent' }>, lane: Lane | undefined) =>
  record.endedAt === undefined && !!lane?.uniform && sameLaunch(record, lane.records[0])

type HelperEntry = Extract<TranscriptItem, { kind: 'agents' }>['agents'][number]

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
  /** Each helper's events, by helper id. */
  lanes: Map<string, Lane>
  /** Calls that preview a document, in any lane: their results update the document's row. */
  previews: Set<string>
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
  /** The first event this build read again: 0 for a whole build, the event count when only helper rows changed. */
  readonly rebuiltFrom: number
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

/** Whether a helper's event reaches the transcript only through that helper's row. */
function helperOwn(event: AgentEvent, previews: ReadonlySet<string>): boolean {
  if (!event.agentId || event.kind === 'agent' || event.requestSource || !HELPER_OWN.has(event.kind)) return false
  if (event.kind === 'tool-use') return !previewsDocument(event)
  if (event.kind === 'tool-result') return !previews.has(event.toolUseId)
  return true
}

/** Whether an event may follow a cut: the thread's own turn-local events, helpers' own events and helper records. */
const tailKind = (event: AgentEvent, previews: ReadonlySet<string>) =>
  !event.agentId
    ? TURN_LOCAL.has(event.kind)
    : event.kind === 'agent'
      ? event.taskType !== 'local_bash'
      : helperOwn(event, previews)

/**
 * Whether the events from `from` build the same rows on their own as after the events before them: each is the thread's
 * own and of a turn-local kind, names no tool call from before, and no failed result there can echo a reply from before.
 * Helpers' own events only change helper rows, which a build replaces. A helper record is of a helper with nothing
 * before, whose row is built with the turns after the cut, or progress of one from before (`progressOnly`).
 */
function standsAlone(
  events: readonly AgentEvent[],
  from: number,
  before: Pick<Cut, 'toolIds' | 'agents'>,
  index: FactsIndex,
  also?: Pick<Cut, 'toolIds' | 'agents'>,
) {
  // `failureEchoes` pairs a failed result with the reply before it until a message or another reply comes.
  let replied = false
  for (let at = from; at < events.length; at++) {
    const event = events[at]!
    if (!tailKind(event, index.previews)) return false
    if (event.agentId && event.kind !== 'agent') continue
    if (event.kind === 'agent' && (before.agents.has(event.agentId) || also?.agents.has(event.agentId))) {
      if (!progressOnly(event, index.lanes.get(event.agentId))) return false
      continue
    }
    const id = toolIdsOf(event)
    if (id !== undefined && (before.toolIds.has(id) || also?.toolIds.has(id))) return false
    if (event.kind === 'tool-use' && previewsDocument(event)) return false
    // `fruitlessRetries` compares what Try again led to with the failure before it.
    if (event.kind === 'user' && isResumePrompt(event.text)) return false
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

/**
 * The rows of the events after a cut at `offset`, named as the whole build names them: a helper card is named by the
 * place of the message it answers. Records of helpers from `before` the cut are left out, since their rows are there.
 * Null when a helper card there belongs to the turns before, which only a whole build places.
 */
function tailRows(
  tail: readonly AgentEvent[],
  tailSeqs: readonly number[],
  offset: number,
  completeBlocksOnly: boolean,
  before: (agent: string) => boolean,
): TranscriptItem[] | null {
  const events: AgentEvent[] = []
  const seqs: number[] = []
  const places: number[] = []
  tail.forEach((event, at) => {
    if (event.kind === 'agent' && before(event.agentId)) return
    events.push(event)
    seqs.push(tailSeqs[at]!)
    places.push(at)
  })
  const items = transcript(events, seqs, completeBlocksOnly)
  for (let at = 0; at < items.length; at++) {
    const item = items[at]!
    if (item.kind !== 'agents') continue
    if (item.earlier) return null
    items[at] = { ...item, id: `agents:${places[Number(item.id.slice('agents:'.length))]! + offset}` }
  }
  return items
}

/** A helper's entry in its agents row, as `transcript` makes it from the helper's records and own events. */
function helperEntry(lane: Lane): HelperEntry | undefined {
  const task = latestTasks([...lane.records, ...lane.own])[0]
  if (!task || task.taskType === 'local_bash') return undefined
  const log = lane.own
    .flatMap((e) => (e.kind === 'text' ? [e.text] : e.kind === 'error' ? [`Error: ${e.message}`] : []))
    .join('\n\n')
  return { ...task, id: task.agentId, type: task.agentType ?? task.taskType ?? '', log }
}

/** Where each of these helpers' rows is; null when a helper that has a row has none here. */
function helperPlaces(
  items: readonly TranscriptItem[],
  agents: ReadonlySet<string>,
  lanes: ReadonlyMap<string, Lane>,
): Map<string, number> | null {
  const places = new Map<string, number>()
  if (!agents.size) return places
  items.forEach((item, at) => {
    if (item.kind === 'agents') for (const agent of item.agents) if (agents.has(agent.id)) places.set(agent.id, at)
  })
  for (const agent of agents) {
    const lane = lanes.get(agent)
    if (!places.has(agent) && lane?.records.length && latestTasks(lane.records)[0]?.taskType !== 'local_bash')
      return null
  }
  return places
}

/** `items` with these helpers' entries built again from their lanes, in a copy of each row that changed. */
function patchHelpers(items: TranscriptItem[], places: ReadonlyMap<string, number>, lanes: ReadonlyMap<string, Lane>) {
  for (const [agent, at] of places) {
    const row = items[at]!
    const entry = helperEntry(lanes.get(agent)!)
    if (row.kind !== 'agents' || !entry) continue
    items[at] = { ...row, agents: row.agents.map((known) => (known.id === agent ? entry : known)) }
  }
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
  known: Pick<Cut, 'toolIds' | 'agents'>,
  index: FactsIndex,
): Cut | null {
  let safe = events.length
  while (safe > lower && tailKind(events[safe - 1]!, index.previews)) safe--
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
  const added = { toolIds: new Set<string>(), agents: new Set<string>() }
  for (let index = lower; index < at; index++) {
    const id = toolIdsOf(events[index]!)
    if (id !== undefined) added.toolIds.add(id)
    const agent = events[index]!.agentId
    if (agent !== undefined) added.agents.add(agent)
  }
  if (!standsAlone(events, at, known, index, added)) return null
  const before = (agent: string) => known.agents.has(agent) || added.agents.has(agent)
  const tail = tailRows(events.slice(at), seqs.slice(at), at, completeBlocksOnly, before)
  if (!tail || !endsWith(items, tail)) return null
  const toolIds = new Set(known.toolIds)
  const agents = new Set(known.agents)
  for (const id of added.toolIds) toolIds.add(id)
  for (const agent of added.agents) agents.add(agent)
  return { index: at, rows: items.length - tail.length, toolIds, agents }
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
  return {
    helpers: [],
    agents: [],
    requests: [],
    goals: [],
    firstGoal: new Map(),
    start: -1,
    version,
    lanes: new Map(),
    previews: new Set(),
  }
}

/** Adds the events from `from` to `index`. */
function extendIndex(index: FactsIndex, events: readonly AgentEvent[], from: number): void {
  for (let at = from; at < events.length; at++) {
    const event = events[at]!
    if (event.kind === 'tool-use' && previewsDocument(event)) index.previews.add(event.toolUseId)
    // `latestTasks` reads every helper record, and every event of a helper's own.
    if (event.agentId || event.kind === 'agent') {
      index.helpers.push(event)
      index.version++
      if (event.kind === 'agent') index.agents.push(at)
      const lane = index.lanes.get(event.agentId!) ?? { records: [], own: [], ends: new Set<number>(), uniform: true }
      index.lanes.set(event.agentId!, lane)
      if (event.kind !== 'agent') lane.own.push(event)
      else {
        if (lane.records.length && !sameLaunch(event, lane.records[0])) lane.uniform = false
        lane.records.push(event)
        if (event.endedAt !== undefined) lane.ends.add(event.endedAt)
      }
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
    cut: findCut(events, seqs, items, completeBlocksOnly, 0, { toolIds: new Set(), agents: new Set() }, index),
    index,
    rebuiltFrom: 0,
  }
}

/** The place of `seq` in the ascending `seqs`, or -1. */
function placeOf(seqs: readonly number[], seq: number): number {
  let low = 0
  let high = seqs.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const at = seqs[middle]!
    if (at === seq) return middle
    if (at < seq) low = middle + 1
    else high = middle - 1
  }
  return -1
}

/**
 * The build after an update made only of helpers' own events and progress records of helpers that already have a row:
 * the same rows with those helpers' rows built again. Null, with `previous` untouched, for any other update.
 */
function helpersOnly(
  previous: TranscriptBuild,
  rows: ReadonlyMap<number, AgentEvent>,
  written: ReadonlySet<number>,
): TranscriptBuild | null {
  const { events, seqs, index } = previous
  const lastSeq = seqs.at(-1) ?? -Infinity
  const appended: number[] = []
  const rewritten: { at: number; event: AgentEvent }[] = []
  for (const seq of written) {
    const event = rows.get(seq)
    if (!event) return null
    if (seq > lastSeq) {
      appended.push(seq)
      continue
    }
    const at = placeOf(seqs, seq)
    if (at < 0) return null
    const before = events[at]!
    if (before === event) continue
    if (!helperOwn(before, index.previews) || !helperOwn(event, index.previews) || before.agentId !== event.agentId)
      return null
    rewritten.push({ at, event })
  }
  if (rows.size !== events.length + appended.length) return null
  appended.sort((a, b) => a - b)
  const changed = new Set<string>()
  const records = new Map<string, AgentEvent[]>()
  let cut = previous.cut
  for (const seq of appended) {
    const event = rows.get(seq)!
    changed.add(event.agentId ?? '')
    if (helperOwn(event, index.previews)) continue
    if (event.kind !== 'agent' || event.taskType === 'local_bash') return null
    const lane = index.lanes.get(event.agentId)
    if (!lane?.records.length) return null
    if (event.endedAt !== undefined && !lane.ends.has(event.endedAt)) return null
    const known = [...lane.records, ...(records.get(event.agentId) ?? [])]
    const latest = latestTasks(known)[0]
    // Where the row stands and which call it hides come from these, so another value can move rows.
    if (
      !latest ||
      latest.taskType !== event.taskType ||
      latest.toolUseId !== event.toolUseId ||
      latest.recovered !== event.recovered
    )
      return null
    records.set(event.agentId, [...(records.get(event.agentId) ?? []), event])
    if (cut?.agents.has(event.agentId) && !progressOnly(event, lane)) cut = null
  }
  for (const { event } of rewritten) changed.add(event.agentId!)
  const places = helperPlaces(previous.items, changed, index.lanes)
  if (!places) return null
  for (const agent of records.keys()) if (!places.has(agent)) return null
  // Consumed from here.
  for (const { at, event } of rewritten) {
    const before = events[at]!
    events[at] = event
    index.helpers[index.helpers.lastIndexOf(before)] = event
    const own = index.lanes.get(event.agentId!)!.own
    own[own.lastIndexOf(before)] = event
    index.version++
  }
  for (const seq of appended) {
    events.push(rows.get(seq)!)
    seqs.push(seq)
  }
  extendIndex(index, events, events.length - appended.length)
  const items = places.size ? previous.items.slice() : previous.items
  patchHelpers(items, places, index.lanes)
  return {
    rows,
    completeBlocksOnly: previous.completeBlocksOnly,
    events,
    seqs,
    items,
    cut,
    index,
    rebuiltFrom: events.length,
    ...(previous.facts ? { facts: previous.facts } : {}),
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
  if (!previous || !written || previous.rows !== rows || previous.completeBlocksOnly !== completeBlocksOnly)
    return buildAll(rows, completeBlocksOnly, previous)
  const helpers = helpersOnly(previous, rows, written)
  if (helpers) return helpers
  const cut = previous.cut
  if (!cut) return buildAll(rows, completeBlocksOnly, previous)
  const { events, seqs } = previous
  const cutSeq = seqs[cut.index]!
  const lastSeq = seqs.at(-1)!
  const held = new Map<number, AgentEvent>()
  for (let at = cut.index; at < seqs.length; at++) held.set(seqs[at]!, events[at]!)
  const added: number[] = []
  let reindex = false
  for (const seq of written) {
    if (seq < cutSeq) return buildAll(rows, completeBlocksOnly, previous)
    // A helper's new end time can carry on a turn before the cut (`resumedTurns`).
    const event = rows.get(seq)
    if (
      event?.kind === 'agent' &&
      event.endedAt !== undefined &&
      !previous.index.lanes.get(event.agentId)?.ends.has(event.endedAt)
    )
      return buildAll(rows, completeBlocksOnly, previous)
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
  if (!standsAlone(tail, 0, cut, previous.index) || !decided(tail, 0))
    return buildAll(rows, completeBlocksOnly, previous)
  const tailItems = tailRows(tail, nextSeqs, cut.index, completeBlocksOnly, (agent) => cut.agents.has(agent))
  if (!tailItems) return buildAll(rows, completeBlocksOnly, previous)
  // Helpers from before the cut whose own events changed: their rows are among the kept ones.
  const earlier = new Set<string>()
  for (const seq of written) {
    const agent = rows.get(seq)?.agentId
    if (agent !== undefined && cut.agents.has(agent)) earlier.add(agent)
  }
  const places = helperPlaces(previous.items.slice(0, cut.rows), earlier, previous.index.lanes)
  if (!places) return buildAll(rows, completeBlocksOnly, previous)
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
  patchHelpers(items, places, index.lanes)
  const later =
    tail.length >= RECUT_AFTER ? findCut(events, seqs, items, completeBlocksOnly, cut.index, cut, index) : null
  return {
    rows,
    completeBlocksOnly,
    events,
    seqs,
    items,
    cut: later ?? cut,
    index,
    rebuiltFrom: cut.index,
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
