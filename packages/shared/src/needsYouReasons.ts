// Why a thread needs the person, in one set of words and one way to open it, for Needs you's rows, a thread's line
// above its message box and Next, on the desktop and the phone.
import { ASKER_PROVIDER_REFUSED, SWITCH_BACK } from '@ramu/shared/providers/askers'
import type { HostDestination } from './hostOverview'
import type { NeedsYouNotice } from './chat/notices'
import type { HeldThread } from './threadCleanup'
import type { TaskPullRequest, ThreadInputRequest } from './types'
import {
  atTurnLimit,
  blockerRank,
  needsYouBlocker,
  type NeedsYouBlocker,
  type NeedsYouChat,
  type ThreadBriefRow,
} from './needsYou'
import type { NeedsYouPlace } from './needsYouOrder'
import { offersConflictWork } from './pullRequestConflicts'
import { pullRequestNeedsReviewer, pullRequestRowDetail } from './pullRequests'
import { routineReminder } from './reminders'

/** One thing a thread needs from the person. */
export type NeedsYouReason =
  /** `request` is absent when the host says the thread waits without listing what it asked. */
  | { kind: 'request'; blocker: NeedsYouBlocker; request?: ThreadInputRequest; sessionId: string | null }
  | { kind: 'turn-limit'; sessionId: string | null }
  | { kind: 'failure'; sessionId: string | null; error?: string }
  | { kind: 'pull-request'; sessionId: string | null; pullRequest: TaskPullRequest }
  | { kind: 'held'; held: Pick<HeldThread, 'reason' | 'due'> }
  | { kind: 'reminder'; notice: NeedsYouNotice }

type Translate = (text: string, values?: Record<string, string | number>) => string

/**
 * Each thing a thread's row stands for, the row's own first: every request it lists, its turn limit, its failure or
 * its pull request, then what the row only counts behind it.
 */
export function rowReasons(row: ThreadBriefRow): NeedsYouReason[] {
  const { chat } = row
  const own = (): NeedsYouReason[] => {
    if (row.kind === 'failure')
      return [{ kind: 'failure', sessionId: chat.sessionId, ...(chat.failure ? { error: chat.failure } : {}) }]
    if (row.kind === 'pull-request')
      return chat.pullRequest
        ? [{ kind: 'pull-request', sessionId: chat.sessionId, pullRequest: chat.pullRequest }]
        : []
    if (row.blocker.kind === 'turn-limit') return [{ kind: 'turn-limit', sessionId: chat.sessionId }]
    const listed = chat.inputSummary?.requests ?? []
    // A helper's request is listed twice when its thread shows it too; the thread's own copy stands for both.
    const forwarded = new Set(
      listed.flatMap(({ source }) => (source?.requestId ? [`${source.sessionId}:${source.requestId}`] : [])),
    )
    const requests = listed.filter((request) => !forwarded.has(`${request.sessionId}:${request.requestId}`))
    const limit: NeedsYouReason[] = atTurnLimit(chat) ? [{ kind: 'turn-limit', sessionId: chat.sessionId }] : []
    if (!requests.length) return [{ kind: 'request', blocker: row.blocker, sessionId: chat.sessionId }, ...limit]
    const reasons = requests.map((request): NeedsYouReason => ({
      kind: 'request',
      blocker: {
        kind: request.kind,
        count: 1,
        ...(request.connector ? { connector: request.connector } : {}),
      },
      request,
      sessionId: request.sessionId,
    }))
    return [...reasons, ...limit]
  }
  return [...own(), ...(row.rest ?? []).flatMap(rowReasons)]
}

/** A thread that waits for the person's answer, and the first thing it asks. */
export interface ThreadAsk<T> {
  thread: T
  reason: NeedsYouReason
}

/**
 * The threads that ask the person a question, an approval or a sign-in, for a project's details: questions first, as
 * agents stop on them. One that failed, rests or reached a limit asks nothing here; the Threads list has it.
 */
export function threadAsks<T>(threads: readonly T[], chatOf: (thread: T) => NeedsYouChat): ThreadAsk<T>[] {
  return threads
    .flatMap((thread) => {
      const chat = chatOf(thread)
      const blocker = needsYouBlocker(chat)
      if (!blocker || blocker.kind === 'turn-limit') return []
      const [reason] = rowReasons({ kind: 'blocker', chat, blocker })
      return reason ? [{ thread, reason, rank: blockerRank(blocker.kind) }] : []
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ thread, reason }) => ({ thread, reason }))
}

/** What waits, when the request itself has no words of its own. */
export function blockerText(blocker: NeedsYouBlocker, t: Translate): string {
  const count = blocker.count ?? 1
  switch (blocker.kind) {
    case 'approval':
      return t(count === 1 ? '1 approval needed' : '{0} approvals needed', { 0: count })
    case 'connector':
      return blocker.connector && count === 1
        ? t('Sign in to {0}', { 0: blocker.connector })
        : t(count === 1 ? 'Sign in to 1 connector' : 'Sign in to {0} connectors', { 0: count })
    case 'question':
      return t(count === 1 ? '1 question to answer' : '{0} questions to answer', { 0: count })
    case 'turn-limit':
      return t('Goal reached its turn limit')
  }
}

/** Why cleanup held a thread and what it would have done. */
export function heldText(held: Pick<HeldThread, 'reason' | 'due'>, t: Translate): string {
  return [
    held.reason === 'uncommitted' ? t('Uncommitted changes') : t('Commits not pushed'),
    held.due === 'archive' ? t('Due to be archived') : t('Due to be deleted'),
  ].join(' · ')
}

/** What a reason says, in the same words wherever it is shown. */
export function reasonText(reason: NeedsYouReason, t: Translate): string {
  switch (reason.kind) {
    case 'request':
      return (reason.request?.title && t(reason.request.title)) || blockerText(reason.blocker, t)
    case 'turn-limit':
      return blockerText({ kind: 'turn-limit' }, t)
    case 'failure':
      return reason.error ? t('Stopped by an error: {0}', { 0: reason.error }) : t('Stopped by an error')
    case 'pull-request':
      return pullRequestRowDetail(reason.pullRequest, t)
    case 'held':
      return heldText(reason.held, t)
    case 'reminder':
      return reason.notice.body || reason.notice.title
  }
}

/** A reason on one line of its own, away from the list whose heading says what kind of thing it is. */
export function reasonLine(reason: NeedsYouReason, t: Translate): string {
  const text = reasonText(reason, t)
  switch (reason.kind) {
    case 'request':
      // A request's own words may not say what is asked; without them the text already does.
      if (!reason.request?.title) return text
      return [
        reason.blocker.kind === 'approval'
          ? t('Approval')
          : reason.blocker.kind === 'connector'
            ? t('Connector request')
            : t('Question'),
        text,
      ].join(' · ')
    case 'pull-request':
      return `${t('Pull request')} ${text}`
    case 'held':
      return `${t('Held by cleanup')} · ${text}`
    case 'reminder':
      return t('Reminder: {0}', { 0: text })
    default:
      return text
  }
}

/** What Next says is waiting in the thread it opens. */
export function nextReasonText(reason: NeedsYouReason, title: string, t: Translate): string {
  const values = { 0: title }
  switch (reason.kind) {
    case 'request':
      return reason.blocker.kind === 'approval'
        ? t('Next: approval in {0}', values)
        : reason.blocker.kind === 'connector'
          ? t('Next: connector request in {0}', values)
          : t('Next: question in {0}', values)
    case 'turn-limit':
      return t('Next: goal at its turn limit in {0}', values)
    case 'failure':
      return t('Next: error in {0}', values)
    case 'pull-request':
      return t('Next: pull request in {0}', values)
    case 'held':
      return t('Next: work not pushed in {0}', values)
    case 'reminder':
      return t('Next: reminder in {0}', values)
  }
}

/** The place a reason is listed in, which decides how urgent it is. */
export function placeOfReason(reason: NeedsYouReason): NeedsYouPlace {
  switch (reason.kind) {
    case 'request':
      return reason.blocker.kind === 'question' ? 'questions' : 'approvals'
    case 'turn-limit':
      return 'goals'
    case 'failure':
      return 'failed'
    case 'pull-request':
      return 'reviews'
    case 'held':
      return 'held'
    case 'reminder':
      return 'reminders'
  }
}

/**
 * Where a thread opens for a reason, whichever button opened it: at the request, at the error it stopped on, or with
 * its pull request beside it.
 */
export function reasonDestination(
  taskId: string,
  reason: NeedsYouReason | undefined,
): Extract<HostDestination, { kind: 'task' }> {
  const task = { kind: 'task' as const, taskId }
  if (!reason || reason.kind === 'held' || reason.kind === 'reminder') return task
  if (reason.kind === 'request' && reason.request)
    return { ...task, sessionId: reason.request.sessionId, requestId: reason.request.requestId }
  const session = reason.sessionId ? { sessionId: reason.sessionId } : {}
  if (reason.kind === 'failure') return { ...task, ...session, ...(reason.sessionId ? { failure: true } : {}) }
  if (reason.kind === 'pull-request') {
    const { repoId, url, number, title } = reason.pullRequest
    return { ...task, ...session, pullRequest: { repoId, url, number, title } }
  }
  return { ...task, ...session }
}

/** Retry goes on after a failure; on a provider the thread may not run on, it takes the thread back instead. */
export const failureStep = (error: string | null | undefined): 'retry' | 'switch-back' =>
  error?.startsWith(ASKER_PROVIDER_REFUSED.slice(0, 60)) ? 'switch-back' : 'retry'

/** The step a reason's one button takes. A request is answered on its own card, so its button leads there. */
export type ReasonStep =
  | 'answer'
  | 'show'
  | 'sign-in'
  | 'continue'
  | 'retry'
  | 'switch-back'
  | 'review-and-send'
  | 'request-review'
  | 'resolve-conflicts'
  | 'open-pull-request'
  | 'push'
  | 'keep'
  | 'reminder-done'

export const REASON_STEP_LABELS: Record<ReasonStep, string> = {
  answer: 'Answer',
  show: 'Show',
  'sign-in': 'Sign in',
  continue: 'Continue',
  retry: 'Retry',
  'switch-back': SWITCH_BACK,
  'review-and-send': 'Review and send',
  'request-review': 'Request review',
  'resolve-conflicts': 'Resolve conflicts',
  'open-pull-request': 'Open',
  push: 'Push',
  keep: 'Keep',
  'reminder-done': 'Done',
}

/** The one step to offer first for a reason; null when it only informs, such as a paused routine's notice. */
export function reasonStep(reason: NeedsYouReason): ReasonStep | null {
  switch (reason.kind) {
    case 'request':
      return reason.blocker.kind === 'approval' ? 'show' : reason.blocker.kind === 'connector' ? 'sign-in' : 'answer'
    case 'turn-limit':
      return 'continue'
    case 'failure':
      return failureStep(reason.error)
    case 'pull-request':
      return reason.pullRequest.prepared
        ? 'review-and-send'
        : pullRequestNeedsReviewer(reason.pullRequest)
          ? 'request-review'
          : offersConflictWork(reason.pullRequest)
            ? 'resolve-conflicts'
            : 'open-pull-request'
    case 'held':
      return reason.held.reason === 'unpushed' ? 'push' : 'keep'
    case 'reminder':
      return routineReminder(reason.notice) ? 'reminder-done' : null
  }
}
