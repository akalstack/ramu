import { pausedSince, turnPauses } from '@ramu/shared/chat/turnPauses'
import { questionState, requestOutcomes } from '@ramu/shared/chat/questions'
import type { AgentEvent, AgentSessionState, PauseCause, ThreadHold, TurnPaused } from '@ramu/shared/types'
import type { AgentService } from '../agent'
import type { Db } from '../db'
import type { ProviderWaits } from './providerWait'
import type { SessionRecorder } from './sessionRecorder'
import type { SessionStore } from './sessionStore'
import type { UserRequests } from './userRequests'

/** Calls that only ask the person, as each provider names them. */
const ASKS =
  /(?:^|__|[./:])(?:ask_user|question_status|request_secret|request_action|AskUserQuestion|request_user_input)$/i
/** Calls that act on a screen a thread can wait in line for. */
const SCREEN = /(?:^|__|[./:])computer_\w+$/

const REQUESTS: ReadonlySet<AgentEvent['kind']> = new Set([
  'question',
  'question-state',
  'permission-request',
  'elicitation',
  'secret-request',
  'request-resolved',
  'provider-wait',
])

export interface TurnPausesHost
  extends
    Pick<SessionStore, 'get' | 'requestEvents'>,
    Pick<SessionRecorder, 'record'>,
    Pick<UserRequests, 'hasBlockingQuestions'>,
    Pick<ProviderWaits, 'providerWait'> {
  helperSummary: AgentService['sessionHelperSummary']
}

interface Call {
  name: string
  /** It started a helper, which is counted as one. */
  helper?: true
}

/**
 * Records when a turn stands still, so its clock counts work: from the moment it cannot move without the person, a
 * usage limit or room on the host, and nothing else in it runs, until it moves again. The transcript keeps each wait, so
 * every device reads the same time and a restart loses none of it.
 */
export class TurnPauses {
  constructor(
    private readonly host: TurnPausesHost,
    private readonly db: Db,
  ) {}

  /** What a thread waits for on its host; set by the server. */
  hold: ((taskId: string) => ThreadHold | null) | undefined

  /** The main agent's calls still open, in the order they began. */
  private readonly calls = new Map<string, Map<string, Call>>()
  /** Sessions with a turn under way in this process. */
  private readonly states = new Map<string, AgentSessionState>()
  private looking = false
  private readonly open = new Map<string, Extract<AgentEvent, { kind: 'turn-pause' }> | null>()

  /** Follows what the session records; a change that can start or end a wait is looked at once it is recorded. */
  noted(id: string, event: AgentEvent): void {
    if (event.kind === 'turn-pause') return
    if (event.kind === 'agent') {
      const call = event.toolUseId && this.calls.get(id)?.get(event.toolUseId)
      if (call) call.helper = true
    } else if (!event.agentId) {
      if (event.kind === 'tool-use') {
        const calls = this.calls.get(id) ?? new Map<string, Call>()
        this.calls.set(id, calls)
        calls.set(event.toolUseId, { ...calls.get(event.toolUseId), name: event.name })
      } else if (event.kind === 'tool-result' && !event.running) this.calls.get(id)?.delete(event.toolUseId)
      else if (event.kind === 'result') this.calls.delete(id)
    }
    const state = this.states.get(id)
    if (REQUESTS.has(event.kind)) this.check(id)
    else if (event.kind === 'agent' || event.kind === 'tool-use' || event.kind === 'tool-result') {
      // While the agent works nothing it does can start a wait, and this is asked for every call.
      if (this.openOf(id) || state === 'needs-input' || (state === 'idle' && event.kind === 'agent')) this.check(id)
    }
  }

  stateChanged(id: string, state: AgentSessionState): void {
    this.states.set(id, state)
    if (state === 'idle' || state === 'failed' || state === 'stopped') this.calls.delete(id)
    this.check(id)
  }

  /** What threads wait for on the host changed. */
  holdsChanged(): void {
    if (this.looking) return
    this.looking = true
    // Read once whatever changed them is done.
    queueMicrotask(() => {
      this.looking = false
      for (const id of [...this.states.keys()]) this.check(id)
    })
  }

  /** Whether its turn stands still on something other than the person: room on the host, or a usage limit. */
  held(id: string): boolean {
    const why = this.openOf(id)?.why
    return why === 'room' || why === 'limit'
  }

  /** The conversation was cut back: what was waited out after the cut went with it. */
  forget(id: string): void {
    this.open.delete(id)
  }

  /** What the turn that began at `from` has waited out so far, and since when it waits now. */
  of(id: string, from: number): TurnPaused | null {
    return pausedSince(turnPauses(this.read(id)), from)
  }

  private read(id: string): AgentEvent[] {
    const rows = this.db
      .prepare(
        "SELECT event FROM agent_events WHERE session_id = ? AND json_extract(event, '$.kind') = 'turn-pause' ORDER BY seq",
      )
      .all(id) as { event: string }[]
    return rows.map((row) => JSON.parse(row.event) as AgentEvent)
  }

  private openOf(id: string) {
    let open = this.open.get(id)
    if (open === undefined) {
      open = turnPauses(this.read(id)).findLast((pause) => pause.to === undefined) ?? null
      this.open.set(id, open)
    }
    return open
  }

  private check(id: string): void {
    let state: AgentSessionState
    try {
      state = this.host.get(id).state
    } catch {
      this.states.delete(id)
      return
    }
    // A restart cut the turn off: whatever it waited for, it stands still until it is carried on.
    if (state === 'restored') return
    const why = this.cause(id, state)
    const open = this.openOf(id)
    if (why === (open?.why ?? null)) return
    const now = Date.now()
    if (open) {
      this.open.set(id, null)
      this.host.record(id, { ...open, to: Math.max(open.from, now) })
    }
    if (why) {
      const pause = { kind: 'turn-pause' as const, why, from: now }
      this.open.set(id, pause)
      this.host.record(id, pause)
    }
  }

  private cause(id: string, state: AgentSessionState): PauseCause | null {
    if (state === 'needs-input') return this.busyWhileAsking(id) ? null : 'person'
    if (state !== 'running' && state !== 'idle') return null
    if (state === 'idle') {
      const { active } = this.host.helperSummary(id)
      if (active && this.host.hasBlockingQuestions(id)) return this.busyWhileAsking(id) ? null : 'person'
      if (!active) {
        if (this.host.providerWait(id)) return 'limit'
        const hold = this.hold?.(this.host.get(id).taskId)
        return hold?.kind === 'room' && hold.next ? 'room' : null
      }
    }
    return this.waitsForRoom(id) ? 'room' : null
  }

  /**
   * Whether something in the turn still runs while it asks the person. Helpers that ask are not at work. Of the agent's
   * own calls only those begun before the one that asks count: one sent along with it waits its turn behind it.
   */
  private busyWhileAsking(id: string): boolean {
    const events = this.host.requestEvents(id)
    const outcomes = requestOutcomes(events)
    const calls = [...(this.calls.get(id) ?? [])].filter(([, call]) => !call.helper)
    const asking = new Set<string>()
    let first = calls.length
    for (const event of events) {
      if (
        event.kind !== 'question' &&
        event.kind !== 'permission-request' &&
        event.kind !== 'elicitation' &&
        event.kind !== 'secret-request'
      )
        continue
      if (outcomes.has(event.requestId)) continue
      if (
        event.kind === 'question' &&
        event.responseMode === 'message' &&
        !questionState(events, event.requestId).waiting
      )
        continue
      const helper = event.requestSource?.agentId ?? event.agentId
      if (helper) {
        asking.add(helper)
        continue
      }
      const named = event.kind === 'permission-request' ? event.toolUseId : undefined
      const at = calls.findIndex(([callId, call]) => (named ? callId === named : ASKS.test(call.name)))
      // A provider that does not say which call asks: the newest one does.
      first = Math.min(first, at < 0 ? Math.max(0, calls.length - 1) : at)
    }
    const { active, waiting } = this.host.helperSummary(id)
    return active > Math.max(waiting, asking.size) || first > 0
  }

  /** Whether everything the turn has open waits for room on the host or its turn on a screen. */
  private waitsForRoom(id: string): boolean {
    const hold = this.hold?.(this.host.get(id).taskId)
    if (!hold) return false
    const calls = [...(this.calls.get(id) ?? [])].filter(([, call]) => !call.helper)
    const { active } = this.host.helperSummary(id)
    if (hold.kind === 'screen' || hold.kind === 'app')
      return !active && !!calls.length && calls.every(([, call]) => SCREEN.test(call.name))
    if (hold.kind === 'room')
      return !!hold.paused && calls.length + active > 0 && hold.paused.commands >= calls.length + active
    if (active || !calls.length) return false
    const queued = new Set(hold.commands.flatMap((command) => command.toolUseId ?? []))
    // A command queued by a call that has returned holds nothing: the agent went on without it.
    if (!queued.size) return calls.length === 1
    return queued.has(calls[0]![0])
  }
}
