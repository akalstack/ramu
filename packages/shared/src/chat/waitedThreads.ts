import { asksPerson, type LifecycleWait, type ThreadLifecycle } from './threadLifecycle'

/** Where a thread another one waits on stands, as that one's row and its list of waited threads say it. */
export type WaitedThreadState = 'working' | 'waiting' | 'needs-you' | 'failed' | 'stopped' | 'finished'

/**
 * A thread another one waits on: one it started or asked whose report is still to come, or one whose delivery it waits
 * for. The task list sends them with each thread, so a row names them without reading those threads itself.
 */
export interface WaitedThread {
  threadId: string
  title: string
  state: WaitedThreadState
}

/** How a waited thread's lifecycle reads on the row that waits on it. */
export function waitedThreadState(lifecycle: ThreadLifecycle): WaitedThreadState {
  const wait = lifecycle.waiting
  if (asksPerson(wait)) return 'needs-you'
  if (lifecycle.state === 'running') {
    if (lifecycle.outcome === 'failed') return 'failed'
    if (lifecycle.outcome === 'stopped') return 'stopped'
    return lifecycle.outcome === 'finished' ? 'finished' : 'working'
  }
  if (lifecycle.state === 'waiting') return wait?.on === 'checks' ? 'working' : 'waiting'
  if (lifecycle.state === 'queued') return 'waiting'
  return 'finished'
}

/**
 * Whether a thread another one started or asked is still waited on, and how it reads there: only while it is queued,
 * working or needs the person (or failed) and its report is still to come. One that finished, delivered, was stopped,
 * marked done or archived, or has reported, never counts, so the row's words clear by themselves.
 */
export function waitedOnThread(thread: {
  threadId: string
  title: string
  lifecycle: ThreadLifecycle
  reported: boolean
  done: boolean
}): WaitedThread | null {
  const { threadId, title, lifecycle } = thread
  if (thread.reported || thread.done) return null
  // A goal the person paused is neither at work nor asking anything.
  if (lifecycle.waiting?.on === 'person' && !asksPerson(lifecycle.waiting)) return null
  const state = waitedThreadState(lifecycle)
  return state === 'finished' || state === 'stopped' ? null : { threadId, title, state }
}

/** How long a waited thread's title runs on a row before it is cut, so the latest message after it still shows. */
export const WAITED_TITLE_CHARS = 32

const shortTitle = (title: string) => {
  const trimmed = title.trim()
  return trimmed.length > WAITED_TITLE_CHARS ? `${trimmed.slice(0, WAITED_TITLE_CHARS - 1).trimEnd()}…` : trimmed
}

/** What a row says while its agent waits on other threads. `text` is an English catalog key with `{0}` from `values`. */
export interface WaitedThreadsLine {
  text: string
  values: Record<string, string | number>
  /** Muted while they work; the needs-you or failed colour once one of them needs the person or failed. */
  tone: 'quiet' | 'need' | 'bad'
  /** The waited threads, the ones that need the person first, then failed ones, then the rest in their order. */
  threads: WaitedThread[]
}

const RANK: Record<WaitedThreadState, number> = {
  'needs-you': 0,
  failed: 1,
  working: 2,
  waiting: 2,
  stopped: 2,
  finished: 2,
}

/**
 * The row's words while its agent waits on threads, the same on the desktop and the phone: which one ("Waiting on
 * Plugins index") or how many ("2 threads working"), muted, since waiting on threads it started is normal. When one of
 * them needs the person or failed, the row says that instead in that tone ("Plugins index needs you"). Null when the
 * thread waits on no thread, none of the listed threads still works, or its host sent no list of them (an older
 * host), so the row keeps its plain status.
 */
export function waitedThreadsLine(
  wait: LifecycleWait | null | undefined,
  waitingOn: readonly WaitedThread[] | null | undefined,
): WaitedThreadsLine | null {
  if (wait?.on !== 'thread' || !waitingOn?.length) return null
  const threads = waitingOn
    .map((thread, index) => ({ thread, index }))
    .sort((a, b) => RANK[a.thread.state] - RANK[b.thread.state] || a.index - b.index)
    .map(({ thread }) => thread)
  const needing = threads.filter((thread) => thread.state === 'needs-you')
  if (needing.length)
    return needing.length === 1
      ? { text: '{0} needs you', values: { 0: shortTitle(needing[0]!.title) }, tone: 'need', threads }
      : { text: '{0} threads need you', values: { 0: needing.length }, tone: 'need', threads }
  const failed = threads.filter((thread) => thread.state === 'failed')
  if (failed.length)
    return failed.length === 1
      ? { text: '{0} failed', values: { 0: shortTitle(failed[0]!.title) }, tone: 'bad', threads }
      : { text: '{0} threads failed', values: { 0: failed.length }, tone: 'bad', threads }
  // Only threads still at work are waited on: one that finished or stopped no longer holds the row.
  const live = threads.filter(isLive)
  if (!live.length) return null
  return live.length === 1
    ? {
        text: wait.goal ? 'Waiting for {0}' : 'Waiting on {0}',
        values: { 0: shortTitle(live[0]!.title) },
        tone: 'quiet',
        threads,
      }
    : { text: '{0} threads working', values: { 0: live.length }, tone: 'quiet', threads }
}

const isLive = (thread: WaitedThread) => thread.state === 'working' || thread.state === 'waiting'

/**
 * Whether a wait on threads is over although no report has come yet: the host listed the waited threads and none of
 * them still works, needs the person or failed. A row and a header then say what the thread itself is doing rather
 * than a wait that nothing will end. Unknown (no list, as an older host sends) is not over.
 */
export function threadWaitOver(waitingOn: readonly WaitedThread[] | null | undefined): boolean {
  return (
    !!waitingOn?.length &&
    !waitingOn.some((thread) => isLive(thread) || thread.state === 'needs-you' || thread.state === 'failed')
  )
}
