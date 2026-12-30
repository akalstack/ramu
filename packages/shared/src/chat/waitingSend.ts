// What a thread's row says about messages still on the device they were sent from: nothing while they are on their way,
// a quiet clock once that has lasted, and a clock that asks for the person only when nothing goes on without them. The
// desktop and the phone keep their own outboxes but share this rule.
import { waitDelay } from '@ramu/shared/chat/delayedStatus'

/** The messages of one thread that have not reached their host. */
export interface WaitingSends {
  count: number
  /** One of them needs the person (`sendNeedsPerson`). */
  attention: boolean
  /** When the oldest was sent. A retry never moves it, so a message sent again keeps its mark. */
  since: number
}

/** What a thread's row counts; null when nothing is on its way. */
export function waitingSends(sends: readonly { sentAt: number; attention: boolean }[]): WaitingSends | null {
  if (!sends.length) return null
  return {
    count: sends.length,
    attention: sends.some((send) => send.attention),
    since: Math.min(...sends.map((send) => send.sentAt)),
  }
}

/** Whether a send that did not go through waits for the person: its host said no, or it will not go again by itself. */
export const sendNeedsPerson = ({ refused, goesAgain }: { refused: boolean; goesAgain: boolean }): boolean =>
  refused || !goesAgain

/**
 * Whether a host is known not to answer (offline, paused, outdated…). One reconnecting may be back in a moment, and one
 * whose state is not known yet is taken as there. Takes the desktop's status words and the phone's.
 */
export const hostAway = (status: string | null | undefined): boolean =>
  !!status && status !== 'connected' && status !== 'online' && status !== 'connecting'

/** How much longer a row keeps quiet about messages on their way; 0 when it says so at once. */
export function sendMarkDelay(
  { attention, since }: Pick<WaitingSends, 'attention' | 'since'>,
  hostStatus: string | null | undefined,
  now: number,
): number {
  return attention || hostAway(hostStatus) ? 0 : waitDelay(since, now)
}
