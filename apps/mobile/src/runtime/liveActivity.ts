import type { LiveActivityThreadStatus } from '@ramu/shared/api'
import { liveActivityClock, liveActivityOngoing } from '@ramu/shared/liveActivity'
import { workClock } from '@ramu/shared/chat/turnPauses'
import { isLimitHold } from '@ramu/shared/chat/goalHold'
import { threadStanding } from '@ramu/shared/chat/threadStatus'
import type { Chat } from './types'

type LiveChat = Pick<Chat, 'id' | 'sessionId' | 'title' | 'status' | 'items' | 'goal' | 'lastActiveAt'> & Partial<Chat>

/** Where one thread stands, as the Live Activity names it; null for one that is archived. */
export function liveThreadStatus(chat: LiveChat): LiveActivityThreadStatus | null {
  if (chat.status === 'archived') return null
  if (chat.status === 'failed') return 'failed'
  const limited = !!chat.waitingUntil || isLimitHold(chat.goal)
  // Under way, though nothing of it may run now: it waits for room, or on checks elsewhere.
  const going = (): LiveActivityThreadStatus =>
    limited ? 'limit' : threadStanding(chat as Chat, chat.goal) === 'waiting' ? 'waiting' : 'working'
  if (chat.status === 'running') return going()
  // A turn that ended while its sub-agents or the commands it waits on still run continues by itself when they finish,
  // and an active goal starts its next turn by itself.
  if (chat.status !== 'needs-input')
    return chat.helperSummary?.active || chat.goal?.status === 'active' ? going() : 'done'
  const open = chat.items.filter(
    (item) =>
      (item.kind === 'permission' && item.decision === undefined) ||
      (item.kind === 'question' && item.answers === undefined) ||
      (item.kind === 'elicitation' && item.outcome === undefined) ||
      (item.kind === 'secret' && item.outcome === undefined),
  )
  // The transcript a phone holds may be only the last turns, so the host's summary of open requests also counts.
  if (open.some((item) => item.kind === 'permission') || (chat.inputSummary?.approvals ?? 0) > 0) return 'approval'
  if (open.length || (chat.inputSummary?.count ?? 0) > 0) return 'question'
  return limited ? 'limit' : 'input'
}

/**
 * The threads of the current stretch of work: those it already followed and any that work or wait now. A thread
 * that finished before the stretch began is not part of it, so the activity never reports old work as done. A chat,
 * in the app or a chat app, is read where it is written: it shows only while it waits on the person, and the threads
 * it starts show as their own.
 */
export function liveActivityThreads(chats: readonly LiveChat[], followed: ReadonlySet<string>) {
  return chats
    .flatMap((chat) => {
      const found = liveThreadStatus(chat)
      const status = chat.channel && (found === 'working' || found === 'done') ? null : found
      return status && (followed.has(chat.id) || liveActivityOngoing(status))
        ? [{ id: chat.id, sessionId: chat.sessionId, title: chat.title, status, at: chat.lastActiveAt }]
        : []
    })
    .sort((a, b) => b.at - a.at)
}

/** The time the activity shows for the threads at work among `threads`, the same one their rows show. */
export function liveActivityTime(
  chats: readonly Pick<Chat, 'id' | 'turnStartedAt' | 'turnPaused'>[],
  threads: readonly { id: string; status: LiveActivityThreadStatus }[],
  startedAt: number,
) {
  const working = new Set(
    threads.filter(({ status }) => status === 'working' || status === 'waiting').map((thread) => thread.id),
  )
  return liveActivityClock(
    chats.flatMap((chat) =>
      working.has(chat.id) && chat.turnStartedAt ? [workClock(chat.turnStartedAt, chat.turnPaused)] : [],
    ),
    startedAt,
  )
}

/** How long nothing may work or wait before the activity calls the work done. */
export const LIVE_ACTIVITY_SETTLE_MS = 6_000

/** What becomes of the activity once a host's work changes; the monitor carries it out. */
type LiveActivityStep = 'start' | 'update' | 'finish' | 'dismiss' | 'none'

/**
 * Decides the activity's next step. Work that needs the person keeps it alive; when nothing runs or waits it shows the
 * finished state, or goes away at once when there is nothing of this stretch to report (one left from an earlier run
 * of Ramu) or the person is already looking at the thread that finished.
 */
export function liveActivityStep(input: {
  active: boolean
  ongoing: number
  followed: number
  online: boolean
  foreground: boolean
  viewingFinished: boolean
  /** How long nothing has worked or waited; unknown counts as settled. */
  quietMs?: number
}): LiveActivityStep {
  if (!input.online) return 'none'
  if (!input.ongoing) {
    if (!input.active) return 'none'
    // A steer or the gap between two turns reads as nothing running for a moment; the work is over only once it stays so.
    if ((input.quietMs ?? Infinity) < LIVE_ACTIVITY_SETTLE_MS) return 'none'
    return !input.followed || input.viewingFinished ? 'dismiss' : 'finish'
  }
  if (!input.active) return input.foreground ? 'start' : 'none'
  return 'update'
}

/**
 * Which of the activities on screen to keep. One the app is not tracking (left from before Ramu restarted) is taken
 * over when the app has none, unless the person dismissed this host's, and every other beside the one kept and the one
 * finishing is ended.
 */
export function keepOneActivity(input: {
  live: string[]
  current: string | null
  finishing: string | null
  dismissed: boolean
}): { adopt: string | null; end: string[] } {
  const live = input.live.filter((id) => id !== input.finishing)
  const adopt = !input.current && !input.dismissed ? (live[0] ?? null) : null
  const kept = input.current ?? adopt
  return { adopt, end: live.filter((id) => id !== kept) }
}

/**
 * Whether a dismissal is over. Swiping the activity away (or it ending in a way Ramu did not ask for) hides it until
 * the next work, so once nothing on the host works or waits, work that starts after it shows the activity again.
 */
export function dismissalOver(input: {
  dismissed: boolean
  ongoing: number
  quietMs?: number
  online: boolean
}): boolean {
  return (
    input.dismissed && input.online && input.ongoing === 0 && (input.quietMs ?? Infinity) >= LIVE_ACTIVITY_SETTLE_MS
  )
}
