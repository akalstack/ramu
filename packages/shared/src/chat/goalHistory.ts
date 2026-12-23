import type { AgentEvent, AgentProvider, ChatGoal, StartedThread } from '../types'
import { goalState, isLimitHold, isUserPaused } from '@ramu/shared/chat/goalHold'
import { contextTokensShort } from '@ramu/shared/chat/compaction'

/** `45s`, `12m`, `3h 05m`: the time a provider's goal loop has spent, as the goal bar shows it. */
function loopTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}s`
  const minutes = Math.floor(s / 60)
  return minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`
}

/**
 * `stalled` is the block Ramu sets after continuations that changed nothing. It is separate from `blocked` (the agent
 * needs input), `paused` (the user paused it) and a provider's usage limit (a paused goal held by the limit), which is
 * never a row here.
 */
export type GoalChangeType =
  | 'set'
  | 'edited'
  | 'paused'
  | 'resumed'
  | 'blocked'
  /** Blocked only while threads the agent started run: nothing for the person to answer. */
  | 'waiting'
  | 'stalled'
  | 'turn-limit'
  /** Closed without verification when its thread was marked done; a verified close reads as its completion. */
  | 'closed'
  | 'cleared'
export type GoalChange = { type: GoalChangeType; goal: ChatGoal }

/**
 * The transcript line for each turning point in a goal, as English translation keys, the same on the desktop and the
 * phone. A provider's usage limit has no row here: it is "Limit reached" and never a failure of the goal.
 */
export const GOAL_NOTE_LABELS: Record<GoalChangeType, string> = {
  set: 'Goal set',
  edited: 'Goal updated',
  paused: 'Goal paused',
  resumed: 'Goal resumed',
  blocked: 'Goal blocked',
  waiting: 'Waiting on threads',
  stalled: 'No progress',
  'turn-limit': 'Goal turn limit reached',
  closed: 'Goal closed without verification',
  cleared: 'Goal cleared',
}

/** A row's translation key and its values: a resume by the starting thread names it. */
export function goalNoteCopy({ type, goal }: GoalChange): [key: string, values?: { 0: string }] {
  return type === 'resumed' && goal.resumedBy
    ? ['Goal resumed by “{0}”', { 0: goal.resumedBy.title }]
    : [GOAL_NOTE_LABELS[type]]
}

/** The start of the reason Ramu gives a goal it blocks for lack of progress. */
export const STALL_REASON = 'No progress'
/** A goal Ramu blocked because continuations changed nothing, as opposed to one the agent blocked for input. */
export const isStallBlock = (goal: ChatGoal) =>
  goal.status === 'blocked' && (goal.stall?.unchanged ?? 0) >= 2 && goal.reason.startsWith(STALL_REASON)

/** What a goal could be waiting on so far in a thread: the threads its agent started, and requests still unanswered. */
class GoalWaits {
  readonly started: StartedThread[] = []
  private readonly open = new Set<string>()

  read(event: AgentEvent) {
    if (event.kind === 'threads-started' && !event.agentId)
      this.started.push(...event.threads.filter((thread) => thread.taskId && !thread.error))
    else if (event.kind === 'request-resolved') this.open.delete(event.requestId)
    else if (
      'requestId' in event &&
      (event.kind === 'question' || event.kind === 'permission-request' || event.kind === 'elicitation')
    )
      this.open.add(event.requestId)
  }

  /** Blocked on threads alone: some were started, and no question or approval waits for the person. */
  onThreads(running?: (thread: StartedThread) => boolean) {
    return this.open.size === 0 && this.started.some((thread) => !running || running(thread))
  }
}

/**
 * Whether a blocked goal waits only on threads its agent started, so the person has nothing to answer. `running` says
 * whether a thread still runs; without it any started thread counts.
 */
export function waitsOnThreads(
  goal: Pick<ChatGoal, 'status' | 'reason' | 'stall'>,
  events: readonly AgentEvent[],
  running?: (thread: StartedThread) => boolean,
): boolean {
  if (goal.status !== 'blocked' || isStallBlock(goal as ChatGoal)) return false
  const waits = new GoalWaits()
  for (const event of events) waits.read(event)
  return waits.onThreads(running)
}

/** Which loop drives a goal, with what a provider's own loop counted, for the goal bar on every device. */
export interface GoalLoop {
  /** The provider whose own /goal drives the turns now; null while none does. */
  provider: AgentProvider | null
  /** `240K`, from the provider's own count. */
  tokens?: string
  /** `4m 05s`, from the provider's own count. */
  time?: string
  /** The provider's last reason, such as its evaluator's verdict. */
  reason?: string
}

export function goalLoop(goal: ChatGoal): GoalLoop {
  const native = goal.native
  return {
    provider: native?.armed ? native.provider : null,
    ...(native?.tokens ? { tokens: contextTokensShort(native.tokens) } : {}),
    ...(native?.seconds ? { time: loopTime(native.seconds) } : {}),
    ...(native?.reason ? { reason: native.reason } : {}),
  }
}

/** A pause undone within this long was a slip or a brief look, not part of the thread's story. */
const BRIEF_PAUSE_MS = 2 * 60_000

/** Events that show the agent working or the person speaking, so goal changes on either side of one both stand. */
const AGENT_WORK = new Set<AgentEvent['kind']>([
  'user',
  'text',
  'thinking',
  'content',
  'tool-use',
  'earlier-work',
  'error',
  'result',
  'question',
  'permission-request',
])

/**
 * The goal events worth a line in the transcript. Every status tick is recorded, but the history only needs the turning points:
 * a goal set or edited, paused, resumed, blocked, stalled, out of turns or cleared. Completion has its own row at the end of its turn,
 * and provider waits and turn counts belong to the live tray.
 *
 * Changes the agent did no work between read as their net effect: a pause undone within a couple of minutes leaves no
 * line, and a goal set and then edited reads as set, with its final wording. A longer pause stays, since it explains a
 * gap in the thread.
 */
export function goalChanges(events: readonly AgentEvent[]): Map<AgentEvent, GoalChange> {
  const changes = new Map<AgentEvent, GoalChange>()
  let previous: ChatGoal | null = null
  let last: { event: AgentEvent; type: GoalChangeType; at: number } | null = null
  // The goal's one "Waiting on threads" row: each later wait moves it down rather than adding another.
  let waiting: AgentEvent | null = null
  let waitingNow = false
  let waitingFor: string | null = null
  const waits = new GoalWaits()
  for (const event of events) {
    waits.read(event)
    if (event.kind !== 'goal') {
      if (!event.agentId && AGENT_WORK.has(event.kind)) last = null
      continue
    }
    const goal = event.goal
    const at = event.at ?? goal?.updatedAt ?? 0
    const add = (type: GoalChangeType, shown: ChatGoal) => {
      // A resume another thread made always shows: the person should see who did it.
      if (last?.type === 'paused' && type === 'resumed' && !shown.resumedBy && at - last.at <= BRIEF_PAUSE_MS) {
        changes.delete(last.event)
        last = null
        return
      }
      const merged = (last?.type === 'set' || last?.type === 'edited') && type === 'edited' ? last.type : null
      if (merged && last) changes.delete(last.event)
      changes.set(event, { type: merged ?? type, goal: shown })
      last = { event, type: merged ?? type, at }
    }
    if (!goal) {
      if (previous && previous.status !== 'completed') add('cleared', previous)
    } else if (!previous || previous.id !== goal.id) {
      if (goal.status !== 'completed') add('set', goal)
    } else if (previous.status === 'completed') {
      /* a finished goal is closed; its row is the completion */
    } else if (goal.closed && !previous.closed) {
      if (goal.status !== 'completed') add('closed', goal)
    } else if (goal.objective !== previous.objective) add('edited', goal)
    else if (goalState(goal) !== goalState(previous)) {
      // A limit hold shares the paused status with a user pause, so compare the state, not the status.
      if (isUserPaused(goal)) add('paused', goal)
      else if (goal.status === 'blocked' && !isStallBlock(goal) && waits.onThreads()) {
        if (waiting) changes.delete(waiting)
        add('waiting', goal)
        waiting = event
      } else if (goal.status === 'blocked') add(isStallBlock(goal) ? 'stalled' : 'blocked', goal)
      else if (goal.status === 'turn-limit') add('turn-limit', goal)
      // Carrying on after its threads finished is what waiting meant; it needs no row of its own.
      else if (goal.status === 'active' && !isLimitHold(previous) && !waitingNow) add('resumed', goal)
      waitingNow = goal.status === 'blocked' && changes.get(event)?.type === 'waiting'
    }
    if (!goal || goal.id !== waitingFor) {
      waiting = null
      waitingNow = false
    }
    waitingFor = goal?.id ?? null
    previous = goal
  }
  return changes
}

/** Changes of a goal back to back as one row: the newest speaks, and what went wrong on the way is not hidden by it. */
export function goalRunNote(
  changes: readonly Pick<GoalChange, 'type'>[],
): { text: string; values: { 0: string }; troubled: boolean } | null {
  if (changes.length < 2) return null
  const trouble = (change: Pick<GoalChange, 'type'>) =>
    change.type === 'blocked' || change.type === 'stalled' || change.type === 'turn-limit'
  const troubled = changes.slice(0, -1).filter(trouble).length
  return troubled
    ? { text: '{0} goal changes, stopped along the way', values: { 0: String(changes.length) }, troubled: true }
    : { text: '{0} goal changes', values: { 0: String(changes.length) }, troubled: false }
}
