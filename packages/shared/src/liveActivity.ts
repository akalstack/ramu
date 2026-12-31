import type { LiveActivityThreadStatus, LiveActivityTone, MobileLiveActivityContent, WorkingCounts } from './api'
import { elapsedText } from '@ramu/shared/chat/agentActivity'
import type { WorkClock } from './chat/turnPauses'

/** How long an activity's content holds before iOS shows it as out of date, unless something updates it first. */
export const LIVE_ACTIVITY_STALE_MS = 10 * 60_000
/** How long the finished activity stays on the Lock Screen: long enough to notice, not for the rest of the day. */
export const LIVE_ACTIVITY_DONE_MS = 4 * 60_000

const ATTENTION: readonly LiveActivityThreadStatus[] = ['approval', 'question', 'input']
/** Nothing of these runs now, and they go on by themselves. */
const HELD: readonly LiveActivityThreadStatus[] = ['limit', 'waiting']
/** Most urgent first: what the person must answer, what broke, what runs, what waits, then what is over. */
const URGENCY: readonly LiveActivityThreadStatus[] = [...ATTENTION, 'failed', 'working', ...HELD, 'done']

const liveActivityNeedsPerson = (status: LiveActivityThreadStatus) => ATTENTION.includes(status)
/** Whether a thread in this state keeps the stretch of work, and so the activity, going. */
export const liveActivityOngoing = (status: LiveActivityThreadStatus) =>
  status === 'working' || HELD.includes(status) || liveActivityNeedsPerson(status)

function tone(counts: { running: number; held: number; waiting: number; failed: number }): LiveActivityTone {
  if (counts.waiting) return 'attention'
  if (counts.failed) return 'failed'
  return counts.running > counts.held ? 'working' : counts.held ? 'waiting' : 'done'
}

/** Threads most urgent first; among threads in the same state the given order is kept. */
export function liveActivityOrder<T extends { status: LiveActivityThreadStatus }>(threads: readonly T[]): T[] {
  return threads
    .map((thread, index) => ({ thread, index }))
    .sort((a, b) => URGENCY.indexOf(a.thread.status) - URGENCY.indexOf(b.thread.status) || a.index - b.index)
    .map(({ thread }) => thread)
}

/**
 * The time the activity shows for threads at work: the longest one's own clock, which leaves out what it waited for.
 * It stands still while every one of them waits. A host that tells no clocks counts from when the activity began.
 */
export function liveActivityClock(
  clocks: readonly WorkClock[],
  startedAt: number,
): Pick<MobileLiveActivityContent, 'startedAt' | 'still'> {
  const counting = clocks.filter((clock) => clock.worked === undefined)
  if (counting.length) return { startedAt: Math.min(...counting.map((clock) => clock.since)) }
  if (!clocks.length) return { startedAt }
  return { startedAt, still: elapsedText(Math.max(...clocks.map((clock) => clock.worked ?? 0))) }
}

/** Longest title a row shows; the Lock Screen truncates further, this keeps the payload small. */
const TITLE_LENGTH = 48

/**
 * The activity's content from the threads of the current stretch, most urgent first, as the phone builds it. Order
 * among threads of the same state is kept, so the caller decides which comes first.
 */
export function liveActivityContent(
  threads: readonly { title: string; status: LiveActivityThreadStatus }[],
  base: Pick<MobileLiveActivityContent, 'startedAt' | 'still' | 'updatedAt' | 'locale'>,
): MobileLiveActivityContent {
  const count = (match: (status: LiveActivityThreadStatus) => boolean) =>
    threads.filter((thread) => match(thread.status)).length
  const counts = {
    running: count((s) => s === 'working' || HELD.includes(s)),
    held: count((s) => HELD.includes(s)),
    waiting: count(liveActivityNeedsPerson),
    failed: count((s) => s === 'failed'),
    done: count((s) => s === 'done'),
  }
  const sorted = liveActivityOrder(threads)
  const need = sorted.find((thread) => liveActivityNeedsPerson(thread.status))?.status as
    MobileLiveActivityContent['need'] | undefined
  return {
    running: counts.running,
    ...(counts.held ? { held: counts.held } : {}),
    waiting: counts.waiting,
    ...base,
    tone: tone(counts),
    ...(need ? { need } : {}),
    ...(counts.failed ? { failed: counts.failed } : {}),
    ...(counts.done ? { done: counts.done } : {}),
    rows: sorted.slice(0, 3).map((thread) => {
      const title = thread.title.replace(/\s+/g, ' ').trim()
      return {
        title: title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1).trimEnd()}…` : title,
        status: thread.status,
      }
    }),
  }
}

/** The content a host pushes: counts only, since a push travels through Apple and possibly Ramu Link. */
export function liveActivityCountsContent(
  counts: WorkingCounts,
  base: Pick<MobileLiveActivityContent, 'startedAt' | 'still' | 'updatedAt' | 'locale'>,
  ended: boolean,
): MobileLiveActivityContent {
  const shown = ended
    ? { running: 0, held: 0, waiting: 0, failed: 0 }
    : {
        running: counts.running,
        held: Math.min(counts.held ?? 0, counts.running),
        waiting: counts.needsInput,
        failed: 0,
      }
  return {
    running: shown.running,
    ...(shown.held ? { held: shown.held } : {}),
    waiting: shown.waiting,
    ...base,
    tone: tone(shown),
    ...(shown.waiting ? { need: 'input' as const } : {}),
  }
}
