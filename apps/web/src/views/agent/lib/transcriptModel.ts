import type { AgentEvent, AgentQuestion, AgentTask, ChatGoal } from '@ramu/shared/types'
import type { ChatBlock as Block } from '@ramu/shared/chat/chatFolding'
import { latestTasks } from '@ramu/shared/chat/agentTasks'
import { isCompacting } from '@ramu/shared/chat/compaction'
import { goalChanges, type GoalChange } from '@ramu/shared/chat/goalHistory'
import { helperGroups } from '@ramu/shared/chat/helperPresentation'
import { providerWaitState, type ProviderWaitState } from '@ramu/shared/chat/providerWait'
import type { QuestionState } from '@ramu/shared/chat/questions'
import { ramuToolMayHaveCard } from '@ramu/shared/chat/ramuTools'
import { placeReports, reportEntry, type ReportPlaces } from '@ramu/shared/chat/reportPlaces'
import { SEGMENT_BREAK, type MatchedApproval, type RequestResolution } from '@ramu/shared/chat/resolvedApprovals'
import { TURN_OUTPUT_KINDS, automaticMessage } from '@ramu/shared/chat/turnResult'
import {
  interactiveRevisions,
  interactiveUpdates,
  type InteractiveRevision,
  type InteractiveUpdate,
} from '@ramu/shared/interactiveRevisions'
import { sameValue, shareList, shareMap } from '../../../lib/shareValues'
import type { ToolResult, Turn } from '../types'
import { matchedApprovalsOf, toBlocks } from './blocks'
import {
  askedQuestionsOf,
  completedGoalsByTurn,
  outcomesOf,
  questionStatesOf,
  resolutionsOf,
  toolResultsOf,
} from './derive'
import { toTurns } from './turns'

type RequestEvent = Extract<AgentEvent, { kind: 'question' | 'elicitation' | 'secret-request' | 'permission-request' }>
type SettingsWaiting = Extract<AgentEvent, { kind: 'settings-waiting' }>

/** What a thread's transcript shows, read from its events: its blocks and turns and every lookup its rows use. */
export interface TranscriptModel {
  events: readonly AgentEvent[]
  blocks: Block[]
  turns: Turn[]
  results: Map<string, ToolResult>
  outcomes: Map<string, string>
  resolutions: Map<string, RequestResolution>
  toolApprovals: Map<string, MatchedApproval>
  questionStates: Map<string, QuestionState>
  askedQuestions: Map<string, AgentQuestion[]>
  interactive: { revisions: Map<string, InteractiveRevision>; updates: Map<string, InteractiveUpdate> }
  goalNotes: Map<AgentEvent, GoalChange>
  /** Every helper's latest state (`latestTasks`). */
  tasks: AgentTask[]
  helpers: ReturnType<typeof helperGroups>
  completedGoals: Map<number, ChatGoal[]>
  providerWait: ProviderWaitState | null
  compacting: boolean
  /** The newest goal event. */
  goal: AgentEvent | undefined
  /** The newest model change held until helpers finish. */
  held: SettingsWaiting | undefined
  /** Every question, elicitation, secret request and approval, in order. */
  requests: RequestEvent[]
  /** The newest result, when no message came after it. */
  lastResult: AgentEvent | undefined
  latestAssistant: Block | undefined
  /** Where each report and question of a started thread is drawn. */
  reports: ReportPlaces<Block>
  /** What decides whether the next update can extend the newest turn instead of reading everything again. */
  facts: ModelFacts
}

interface ModelFacts {
  /** Calls shown as their own cards (Ramu's tools with their own UI, the calls that started sub-agents). */
  cardCalls: Set<string>
  /** Calls a sub-agent's card stands for. */
  agentCalls: Set<string>
  /** Calls an approval names. */
  askedCalls: Set<string>
  /** Calls a helper's state names. */
  taskCalls: Set<string>
  /** The newest result may still be found to carry its turn on (see `pendingResult`). */
  pendingResult: boolean
}

/** Kinds whose rows only ever extend the end of the transcript. */
const EXTENDING = new Set<AgentEvent['kind']>(['text', 'thinking', 'tool-use', 'tool-result', 'usage', 'context'])
/** Kinds `toBlocks` passes over without ending a run of calls. */
const PASSED_OVER = new Set<AgentEvent['kind']>([
  'tool-result',
  'usage',
  'context',
  'init',
  'title',
  'provider-wait',
  'state',
  'queue',
  'settings-waiting',
  'request-resolved',
  'question-state',
  'command-wait',
])
const REQUESTS = new Set<AgentEvent['kind']>(['question', 'elicitation', 'secret-request', 'permission-request'])

/** A sub-agent's own output: its card stands for it in the transcript. */
const sideOutput = (event: AgentEvent) => !!event.agentId && event.kind !== 'agent'
const of =
  (...kinds: AgentEvent['kind'][]) =>
  (event: AgentEvent) =>
    kinds.includes(event.kind)

/**
 * Reads `events` into the transcript, reusing what `previous` read. Events stream in at the end, so an update usually
 * only adds to the newest turn: that turn alone is rebuilt, every other turn and block keeps its object, and a lookup is
 * read again only when an event of a kind it reads changed. Anything else (an earlier row replaced, a card moving, a
 * result) reads the whole transcript again, keeping the objects of whatever came out the same.
 */
export function reduceTranscript(previous: TranscriptModel | null, events: readonly AgentEvent[]): TranscriptModel {
  if (previous?.events === events) return previous
  if (!previous) return build(null, events, { changed: [], from: 0, placesKept: false }, null)
  const from = sharedPrefix(previous.events, events)
  // The rows after the change that are the same objects in both, so an earlier row read again counts alone.
  const room = Math.min(previous.events.length, events.length) - from
  let after = 0
  while (after < room && previous.events.at(-1 - after) === events.at(-1 - after)) after++
  const changed = [
    ...previous.events.slice(from, previous.events.length - after),
    ...events.slice(from, events.length - after),
  ]
  return build(
    previous,
    events,
    { changed, from, placesKept: after === 0 || previous.events.length === events.length },
    extend(previous, events, from),
  )
}

function build(
  previous: TranscriptModel | null,
  events: readonly AgentEvent[],
  /**
   * The events added, replaced or removed; where the first of them is; and whether every event before the end keeps
   * its place (they were all at the end, or replaced as many as they were).
   */
  update: { changed: readonly AgentEvent[]; from: number; placesKept: boolean },
  extended: { blocks: Block[]; turns: Turn[] } | null,
): TranscriptModel {
  const list = events as AgentEvent[]
  const { changed, from, placesKept } = update
  // A lookup that reads only `test`'s events stays when none of them was added, replaced or removed.
  const keeps = (test: (event: AgentEvent) => boolean) => !!previous && !changed.some(test)
  const was = previous ?? undefined
  const blocks = extended?.blocks ?? shareBlocks(was?.blocks, toBlocks(list))
  const turns = extended?.turns ?? shareTurns(was?.turns, toTurns(blocks, list))
  const goalAt = of('goal')
  const asked = of('permission-request', 'request-resolved')
  const tasks = was && keeps((event) => !!event.agentId) ? was.tasks : shareList(was?.tasks, latestTasks(list))
  return {
    events,
    blocks,
    turns,
    results: was && keeps(of('tool-result')) ? was.results : toolResultsOf(list),
    outcomes: was && keeps(asked) ? was.outcomes : shareMap(was?.outcomes, outcomesOf(list)),
    resolutions: was && keeps(asked) ? was.resolutions : shareMap(was?.resolutions, resolutionsOf(list)),
    // Only an update that extended the newest turn is known to leave every approval on the call it was matched to.
    toolApprovals: was && extended ? was.toolApprovals : shareMap(was?.toolApprovals, matchedApprovalsOf(list)),
    questionStates:
      was && keeps(of('question', 'elicitation', 'question-state', 'request-resolved'))
        ? was.questionStates
        : shareMap(was?.questionStates, questionStatesOf(list)),
    askedQuestions:
      was && keeps(of('question')) ? was.askedQuestions : shareMap(was?.askedQuestions, askedQuestionsOf(list)),
    interactive:
      was && keeps(of('interactive', 'tool-use', 'tool-result')) ? was.interactive : interactiveOf(was, events),
    // Goal notes also read the work between goals, so they stay only when every goal comes before what changed.
    goalNotes:
      was && keeps(goalAt) && !list.slice(from).some(goalAt)
        ? was.goalNotes
        : shareMap(was?.goalNotes, goalChanges(events)),
    // Helper groups read where events are, so they stay only while every event keeps its place.
    tasks,
    helpers:
      was && placesKept && tasks === was.tasks && !changed.some((event) => helperRead(event, was.facts))
        ? was.helpers
        : helperGroups(list),
    completedGoals:
      was && extended && keeps(goalAt)
        ? was.completedGoals
        : shareMap(was?.completedGoals, completedGoalsByTurn(list, turns)),
    providerWait: was && keeps(of('provider-wait')) ? was.providerWait : providerWaitState(events),
    compacting:
      was && keeps((event) => !event.agentId && ['compaction', 'result', 'error', 'settings'].includes(event.kind))
        ? was.compacting
        : isCompacting(list),
    goal: was && keeps(goalAt) ? was.goal : events.findLast(goalAt),
    held:
      was && keeps(of('settings-waiting'))
        ? was.held
        : events.findLast((event): event is SettingsWaiting => event.kind === 'settings-waiting'),
    requests:
      was && keeps((event) => REQUESTS.has(event.kind))
        ? was.requests
        : events.filter((event): event is RequestEvent => REQUESTS.has(event.kind)),
    lastResult: was && keeps(of('result', 'user')) ? was.lastResult : lastResultOf(events),
    latestAssistant: blocks.findLast((block) => block.kind === 'event' && block.event.kind === 'text'),
    // Extending the newest turn adds no message or card, so every report stays where it was.
    reports: was && extended ? was.reports : reportsOf(blocks),
    facts: was && extended ? was.facts : factsOf(events),
  }
}

const reportsOf = (blocks: readonly Block[]) =>
  placeReports(
    blocks.flatMap((block) => {
      const entry = block.kind === 'event' ? reportEntry(block, block.event) : null
      return entry ? [entry] : []
    }),
  )

/** How many items at the start are the same objects in both lists. */
function sharedPrefix<T>(previous: readonly T[], next: readonly T[]): number {
  const length = Math.min(previous.length, next.length)
  let index = 0
  while (index < length && previous[index] === next[index]) index++
  return index
}

/**
 * The blocks and turns after an update that only replaced or added rows at the end of the newest, unfinished turn (a
 * reply or thought streaming, calls and their results), or null when the whole transcript must be read again. Each
 * condition stands for a way `toBlocks` or `toTurns` reads one event in the light of another.
 */
function extend(
  previous: TranscriptModel,
  events: readonly AgentEvent[],
  from: number,
): { blocks: Block[]; turns: Turn[] } | null {
  const { facts } = previous
  const removed = previous.events.slice(from)
  const added = events.slice(from)
  const last = previous.turns.at(-1)
  // A finished turn may be carried on or followed by a new one, and a result not yet settled may join turns.
  if (!last || last.ended || facts.pendingResult) return null
  // Rows taken away may have been the work that settled the newest result.
  if (removed.length && pendingResult(previous.events, from)) return null
  let calls = false
  for (const event of [...removed, ...added]) {
    if (sideOutput(event)) continue
    if (!EXTENDING.has(event.kind)) return null
    // A failure can make the call before it a false start, or a retry of its own.
    if (event.kind === 'tool-result' && (event.isError || event.status === 'failed')) return null
    if (event.kind === 'tool-use' && event.status === 'failed') return null
    if (event.kind === 'tool-use') {
      if (previousCallFailed(previous.events)) return null
      // A call that may pair with a card or goal event, or one an approval names, changes rows other than its own.
      if (ramuToolMayHaveCard(event) || facts.agentCalls.has(event.toolUseId) || facts.askedCalls.has(event.toolUseId))
        return null
      calls = true
    }
    // A result settling or failing a card/goal call can change whether its tool row or paired event shows.
    if (event.kind === 'tool-result' && facts.cardCalls.has(event.toolUseId)) return null
  }
  // An approval in the open stretch of work could be matched to a call joining it.
  if (calls && openApproval(previous.events, from)) return null
  const blocks = previous.blocks.slice()
  for (const event of removed.toReversed()) {
    if (sideOutput(event)) continue
    const end = blocks.at(-1)
    if (event.kind === 'tool-use') {
      if (end?.kind !== 'tools' || end.tools.at(-1) !== event) return null
      blocks.pop()
      if (end.tools.length > 1) blocks.push({ kind: 'tools', tools: end.tools.slice(0, -1) })
    } else if (event.kind === 'text' || event.kind === 'thinking') {
      if (end?.kind !== 'event' || end.event !== event) return null
      blocks.pop()
    }
  }
  let joins = joinsRun(blocks, previous.events, from)
  if (joins === null) return null
  for (const event of added) {
    if (sideOutput(event)) continue
    if (event.kind === 'tool-use') {
      const end = blocks.at(-1)
      if (joins && end?.kind === 'tools') blocks[blocks.length - 1] = { kind: 'tools', tools: [...end.tools, event] }
      else blocks.push({ kind: 'tools', tools: [event] })
      joins = true
    } else if (event.kind === 'text' || event.kind === 'thinking') {
      blocks.push({ kind: 'event', event })
      joins = false
    }
  }
  const kept = sharedPrefix(previous.blocks, blocks)
  // Only results, usage or a helper's own output came: every block and turn stays as it was.
  if (kept === blocks.length && kept === previous.blocks.length)
    return { blocks: previous.blocks, turns: previous.turns }
  // The blocks that left must be the newest turn's last items, and none of them what carried it on.
  const gone = previous.blocks.slice(kept)
  const itemsKept = last.items.length - gone.length
  if (itemsKept < 0) return null
  // A turn no message of its own starts (work picked up by itself, a late steer) begins with its first item, which
  // also sets its key and its start; it is read again when that item changes.
  const opened = last.user?.kind === 'event' && last.user.event.kind === 'user' && !last.user.event.steered
  if (itemsKept === 0 && gone.length && !opened) return null
  if (gone.some((block, index) => last.items[itemsKept + index] !== block || last.resumes?.includes(block))) return null
  const turn: Turn = { ...last, items: [...last.items.slice(0, itemsKept), ...blocks.slice(kept)] }
  return { blocks, turns: [...previous.turns.slice(0, -1), turn] }
}

/**
 * Whether a call added after `from` joins the run of calls the blocks end with: the last event `toBlocks` drew before
 * it is that run's last call, with only rows it passes over in between. Null when what lies in between cannot be told
 * from here (a card updated in place, a folded notice).
 */
function joinsRun(blocks: readonly Block[], events: readonly AgentEvent[], from: number): boolean | null {
  const end = blocks.at(-1)
  // `toBlocks` folds no run of calls away, so blocks that do not end in one did not before folding either.
  if (end?.kind !== 'tools') return false
  const lastCall = end.tools.at(-1)
  for (let index = from - 1; index >= 0; index--) {
    const event = events[index]!
    if (sideOutput(event) || PASSED_OVER.has(event.kind)) continue
    return event === lastCall ? true : null
  }
  return null
}

/** Whether an approval waits in the stretch of work open at `from`, where a new call could be matched to it. */
function openApproval(events: readonly AgentEvent[], from: number): boolean {
  for (let index = from - 1; index >= 0; index--) {
    const event = events[index]!
    if (sideOutput(event)) continue
    if (event.kind === 'permission-request') return true
    if (SEGMENT_BREAK.has(event.kind)) return false
  }
  return false
}

/** Whether `event` could change `helperGroups`: a message that starts a turn, a helper, or a call a helper names. */
const helperRead = (event: AgentEvent, facts: ModelFacts) =>
  !!event.agentId || event.kind === 'user' || (event.kind === 'tool-use' && facts.taskCalls.has(event.toolUseId))

/** The newest result, when no message came after it. */
function lastResultOf(events: readonly AgentEvent[]): AgentEvent | undefined {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.kind === 'user') return undefined
    if (event.kind === 'result') return event
  }
  return undefined
}

function factsOf(events: readonly AgentEvent[]): ModelFacts {
  const agentCalls = new Set<string>()
  const askedCalls = new Set<string>()
  const taskCalls = new Set<string>()
  const cardCalls = new Set<string>()
  for (const event of events) {
    if (event.kind === 'agent') {
      if (event.toolUseId) taskCalls.add(event.toolUseId)
      if (event.taskType !== 'local_bash' && event.toolUseId) {
        agentCalls.add(event.toolUseId)
        cardCalls.add(event.toolUseId)
      }
    } else if (event.kind === 'permission-request' && event.toolUseId) askedCalls.add(event.toolUseId)
    else if (event.kind === 'tool-use' && !event.agentId && ramuToolMayHaveCard(event)) cardCalls.add(event.toolUseId)
  }
  return { cardCalls, agentCalls, askedCalls, taskCalls, pendingResult: pendingResult(events) }
}

/**
 * Whether the newest result may still be found to carry its turn on (`resumedTurns`, `goalCarriedOn`): no work with a
 * time, and no message, has come after it among the events before `end`. Work arriving then can join the turns after
 * it to the turn before.
 */
function pendingResult(events: readonly AgentEvent[], end = events.length): boolean {
  for (let index = end - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.agentId) continue
    if (event.kind === 'result') return true
    if (event.kind === 'user' && !event.steered && (!automaticMessage(event) || event.at !== undefined)) return false
    if ((TURN_OUTPUT_KINDS.includes(event.kind) || event.kind === 'earlier-work') && event.at !== undefined)
      return false
  }
  return false
}

function interactiveOf(previous: TranscriptModel | undefined, events: readonly AgentEvent[]) {
  const held = previous?.interactive
  const revisions = shareMap(held?.revisions, interactiveRevisions(events))
  const updates = shareMap(held?.updates, interactiveUpdates(events))
  return held && held.revisions === revisions && held.updates === updates ? held : { revisions, updates }
}

/** `next` with every block that draws the same as one of `previous` replaced by that block. */
function shareBlocks(previous: readonly Block[] | undefined, next: Block[]): Block[] {
  if (!previous?.length) return next
  const byFirst = new Map<AgentEvent, Block>()
  for (const block of previous) byFirst.set(block.kind === 'tools' ? block.tools[0]! : block.event, block)
  let same = previous.length === next.length
  const shared = next.map((block, index) => {
    // A folded settings change is drawn from a new event each time, so it is matched by its place.
    const held = byFirst.get(block.kind === 'tools' ? block.tools[0]! : block.event) ?? previous[index]
    const kept = held && sameBlock(held, block) ? held : block
    if (kept !== previous[index]) same = false
    return kept
  })
  return same ? (previous as Block[]) : shared
}

function sameBlock(a: Block, b: Block): boolean {
  if (a.kind === 'tools' || b.kind === 'tools')
    return a.kind === 'tools' && b.kind === 'tools' && sameItems(a.tools, b.tools)
  if (a.repeats !== b.repeats) return false
  // Rows look their events up by object, so a block keeps the event it was read from. Only the cards `toBlocks` makes
  // up (a folded settings change, a started thread's question) are new objects on every read.
  return a.event === b.event || (SYNTHETIC.has(b.event.kind) && sameValue(a.event, b.event))
}

const SYNTHETIC = new Set<AgentEvent['kind']>(['settings', 'thread-question'])

const sameItems = <T>(a: readonly T[] | undefined, b: readonly T[] | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((item, index) => item === b[index]))

/** `next` with every turn that equals the previous turn of the same key replaced by that turn. */
function shareTurns(previous: readonly Turn[] | undefined, next: Turn[]): Turn[] {
  if (!previous?.length) return next
  const byKey = new Map(previous.map((turn) => [turn.key, turn]))
  let same = previous.length === next.length
  const shared = next.map((turn, index) => {
    const held = byKey.get(turn.key)
    const kept = held && sameTurn(held, turn) ? held : turn
    if (kept !== previous[index]) same = false
    return kept
  })
  return same ? (previous as Turn[]) : shared
}

function sameTurn(a: Turn, b: Turn): boolean {
  return (
    a.user === b.user &&
    a.ended === b.ended &&
    a.interrupted === b.interrupted &&
    a.unreported === b.unreported &&
    a.nextMessage === b.nextMessage &&
    a.startedAt === b.startedAt &&
    a.cut === b.cut &&
    a.endedAt === b.endedAt &&
    sameItems(a.items, b.items) &&
    sameItems(a.resumes, b.resumes)
  )
}

/** Whether the last call made so far had failed, so a call joining may be its retry. */
const previousCallFailed = (events: readonly AgentEvent[]): boolean => {
  const last = events.findLast((event) => event.kind === 'tool-use' && !event.agentId)
  return (
    !!last &&
    last.kind === 'tool-use' &&
    (last.status === 'failed' ||
      events.some((event) => event.kind === 'tool-result' && event.toolUseId === last.toolUseId && event.isError))
  )
}
