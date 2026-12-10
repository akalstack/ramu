import type { ChatGoal } from '../types/goal'
import { goalContinues } from './goalHold'

/**
 * Decides when a thread has really finished, so every notifier agrees with the thread list: a goal that continues or is
 * blocked is not finished, and neither is a thread whose independent helpers are still running. A finished notice that
 * is held for helpers goes out on the next idle state once they have settled. A thread is finished once per message the
 * person sends: when the agent carries the work on by itself afterwards (a background command or helper it started
 * finished and woke it), that is the same piece of work, so its end says nothing new.
 */
export function createFinishedGate() {
  const held = new Set<string>()
  /** Threads whose finish was already announced since the person last wrote to them. */
  const told = new Set<string>()
  return {
    /** The person wrote to the thread: the work it starts is new, and its finish is news again. */
    wrote(id: string): void {
      told.delete(id)
    },
    /** Whether the thread's finish was already announced and the person has not written since: work it picks up now is a wake. */
    announced(id: string): boolean {
      return told.has(id)
    },
    /**
     * Call for each session state event. `turnEnded` is true when the session was working before this idle event.
     * Returns whether a finished notice should be sent now.
     */
    settle(
      id: string,
      state: string,
      input: { turnEnded: boolean; goal?: Pick<ChatGoal, 'status' | 'pausedBy'> | null; helpers: number },
    ): boolean {
      if (state !== 'idle') {
        held.delete(id)
        return false
      }
      if (!input.turnEnded && !held.has(id)) return false
      if (input.goal && (goalContinues(input.goal) || input.goal.status === 'blocked')) {
        held.delete(id)
        return false
      }
      if (input.helpers > 0) {
        held.add(id)
        if (held.size > 500) held.delete(held.values().next().value!)
        return false
      }
      held.delete(id)
      if (told.has(id)) return false
      told.add(id)
      if (told.size > 5000) told.delete(told.values().next().value!)
      return true
    },
  }
}
