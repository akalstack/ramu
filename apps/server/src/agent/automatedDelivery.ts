import type { MessageOrigin } from '@ramu/shared/types'

/**
 * Who a message to a thread comes from, as far as its right to start a turn goes:
 * - `person`: the person wrote it or started it themselves (a message, a review, a routine they set, a chat app).
 * - `asked`: Ramu sends it as part of something the person or an agent asked of this thread just now, such as a fix.
 * - `peer`: another thread's or host's agent wrote it.
 * - `report`: a thread this one started or follows reports back.
 * - `watch`: Ramu noticed something by itself (checks, review comments, a site, a device, a command that ended).
 */
export type MessageSource = 'person' | 'asked' | 'peer' | 'report' | 'watch'

/** The state of the thread a message is for. */
export interface ThreadRest {
  /** Marked done. */
  done: boolean
  archived: boolean
  /** Its queue is paused. */
  paused: boolean
  /** It rests after a turn the person stopped. */
  stopped: boolean
  /** A turn is running. */
  writing: boolean
}

/**
 * What happens to a message:
 * - `deliver`: it starts a turn, or joins the running one.
 * - `hold`: it waits in the thread's paused queue, where the person sees it; their next message there, or Resume, sends
 *   it. Nothing wakes the thread.
 * - `drop`: it is not kept at all.
 */
export type MessageDecision = 'deliver' | 'hold' | 'drop'

/** Whether the person wrote it themselves, in the app or in a chat app; routines and other agents did not. */
export const isPersons = ({ from }: { from?: MessageOrigin }): boolean =>
  !from || (from.kind === 'channel-message' && !!from.owner)

export function messageSource(fromUser: boolean, from: MessageOrigin | undefined, review: boolean): MessageSource {
  if (fromUser || review) return 'person'
  if (from?.kind === 'ramu') return from.asked ? 'asked' : 'watch'
  if (from?.kind === 'thread-report') return 'report'
  return 'peer'
}

/**
 * Whether a message may reach a thread in the state it is in. Only the person, and what they asked for, wakes a thread
 * they stopped, paused, finished or put away; everything else waits there for them, and what Ramu noticed by itself
 * about an archived thread is of no use to anyone by the time it is opened again.
 */
export function messageDecision(source: MessageSource, rest: ThreadRest): MessageDecision {
  if (source === 'person') return 'deliver'
  if (rest.archived && source === 'watch') return 'drop'
  if (rest.done || rest.archived) return 'hold'
  if (source === 'asked') return 'deliver'
  if (rest.paused) return 'hold'
  if (rest.stopped && !rest.writing) return 'hold'
  return 'deliver'
}
