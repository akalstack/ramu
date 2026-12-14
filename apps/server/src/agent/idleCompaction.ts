import type { AgentSessionInfo, ContextUsage, MessageOrigin } from '@ramu/shared/types'
import { goalContinues } from '@ramu/shared/chat/goalHold'
import { requestOutcomes } from '@ramu/shared/chat/questions'
import { freshContinuationDue } from './freshContinuation'
import type { GoalManager } from './goalManager'
import type { MessageDispatcher } from './messageDispatcher'
import type { ProviderWaits } from './providerWait'
import type { SessionStore } from './sessionStore'

/**
 * Context below which an idle thread is left as it is: re-reading a smaller conversation without the cache costs little,
 * and compacting would lose detail for a small saving. Matches Claude Code's own idle-compaction threshold.
 */
const IDLE_COMPACTION_MIN_TOKENS = 200_000
/** How long before the prompt cache expires the compaction starts: room for the session to take it while still warm. */
const IDLE_COMPACTION_LEAD_MS = 2 * 60_000
/** The longest delay a Node timer takes; a later moment is looked at again when this one fires. */
const MAX_TIMER_MS = 2_147_483_647

const ORIGIN: MessageOrigin = {
  kind: 'ramu',
  title: 'Compacted this idle thread while its prompt cache was still warm',
  // Upkeep that asks nothing of the agent: a thread the person stopped is compacted like any other.
  asked: true,
  compaction: true,
}

/** What IdleCompaction needs from the rest of the service. */
interface IdleCompactionHost
  extends
    Pick<
      SessionStore,
      | 'eventsOfKinds'
      | 'get'
      | 'hasNativeWork'
      | 'isRecoveryPending'
      | 'latestEvent'
      | 'queued'
      | 'requestEvents'
      | 'threadDone'
    >,
    Pick<GoalManager, 'continuing' | 'getGoal'>,
    Pick<ProviderWaits, 'providerWait'>,
    Pick<MessageDispatcher, 'submit' | 'workspaceBusy'> {
  context(id: string): ContextUsage | null
  /** Ramu's own background commands the thread's last turn said it waits on; they wake it when they end. */
  heldCommands(id: string): boolean
  shutdown(): boolean
}

/**
 * When a large Claude thread should compact while idle: two minutes before the prompt cache of its last request
 * expires. Null when it never should: another provider, a small or unknown context, or no known cache lifetime.
 */
function idleCompactionAt(session: Pick<AgentSessionInfo, 'provider'>, context: ContextUsage | null) {
  if (session.provider !== 'claude-code' || !context?.lastRequestAt || !context.cacheTtlMs) return null
  if (!Number.isFinite(context.used) || context.used < IDLE_COMPACTION_MIN_TOKENS) return null
  const expiresAt = context.lastRequestAt + context.cacheTtlMs
  return { startAt: expiresAt - IDLE_COMPACTION_LEAD_MS, expiresAt }
}

/**
 * Claude Code compacts on its own only near the context limit when Ramu drives it, so an idle thread with a large
 * context re-reads all of it at full price once its prompt cache expires. Shortly before that, while the cache is still
 * warm, Ramu sends `/compact` itself. The timer is armed with each context reading; one that arrives later (a new turn)
 * replaces it. Timers live in memory, so a host restart skips the compactions still waiting.
 */
export class IdleCompaction {
  private readonly timers = new Map<string, NodeJS.Timeout>()

  constructor(private readonly host: IdleCompactionHost) {}

  /** A thread's context was read: wait until shortly before its cache expires. */
  contextRead(id: string, context: ContextUsage): void {
    this.cancel(id)
    if (this.host.shutdown()) return
    let window: ReturnType<typeof idleCompactionAt>
    try {
      window = idleCompactionAt(this.host.get(id), context)
    } catch {
      return
    }
    if (!window || Date.now() >= window.expiresAt) return
    const timer = setTimeout(
      () => {
        this.timers.delete(id)
        this.compactIfDue(id)
      },
      Math.min(Math.max(0, window.startAt - Date.now()), MAX_TIMER_MS),
    )
    timer.unref?.()
    this.timers.set(id, timer)
  }

  cancel(id: string): void {
    clearTimeout(this.timers.get(id))
    this.timers.delete(id)
  }

  private compactIfDue(id: string): void {
    if (this.host.shutdown()) return
    let session: AgentSessionInfo
    try {
      session = this.host.get(id)
    } catch {
      return
    }
    const context = this.host.context(id)
    const window = idleCompactionAt(session, context)
    const now = Date.now()
    if (!window || now >= window.expiresAt) return
    // A timer that fires early (a delay past the timer limit, or a newer request) waits again for the right moment.
    if (now < window.startAt) return this.contextRead(id, context!)
    if (!this.mayCompact(session)) return
    void this.host.submit(id, '/compact', 'queue', [], undefined, false, ORIGIN).catch(() => {
      // The thread moved on (a turn started, its provider changed) between the checks and the send; nothing to undo.
    })
  }

  /**
   * Only an idle main thread nobody is about to continue: a compaction then would swallow what arrives for the next
   * turn, or wake a goal the person or the agent left waiting.
   */
  private mayCompact(session: AgentSessionInfo): boolean {
    const { id } = session
    if (session.parentId || session.state !== 'idle') return false
    const last = this.host.latestEvent(id, 'user', 'compaction')
    // One idle spell compacts at most once.
    if (!last || last.kind === 'compaction' || last.text.trim().toLowerCase() === '/compact') return false
    // One that has compacted many times starts its next turn in a fresh session instead; compacting now is wasted.
    if (freshContinuationDue(this.host.eventsOfKinds(id, ['compaction', 'settings']))) return false
    const goal = this.host.getGoal(id)
    // An active goal continues by itself, and any new message counts as the input a stalled one waits for; a blocked
    // one resumes with the next message.
    if (goalContinues(goal) || goal?.status === 'blocked' || this.host.continuing().includes(id)) return false
    return !(
      this.host.threadDone(id) ||
      this.host.queued(id).length ||
      this.host.providerWait(id) ||
      this.host.isRecoveryPending(id) ||
      this.unanswered(id) ||
      this.host.hasNativeWork(id) ||
      this.host.heldCommands(id) ||
      this.host.workspaceBusy(session.covers)
    )
  }

  /** A question, approval or secret still waiting for the person, even one the agent did not stop for. */
  private unanswered(id: string): boolean {
    const events = this.host.requestEvents(id)
    const outcomes = requestOutcomes(events)
    return events.some(
      (event) =>
        (event.kind === 'question' ||
          event.kind === 'permission-request' ||
          event.kind === 'elicitation' ||
          event.kind === 'secret-request') &&
        !outcomes.has(event.requestId),
    )
  }
}
