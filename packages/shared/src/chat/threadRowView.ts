// What a started or reported thread's one compact row says, the same on the desktop and the phone: its state, the words
// that must be read without opening the row, what the person can do, and where its pull requests stand in one phrase.
import type { StatusKind } from '../tokens'
import type {
  StartedThread,
  TaskPullRequest,
  TaskPullRequestOther,
  ThreadInputRequest,
  ThreadReportOrigin,
} from '../types'
import type { ThreadQuestionEvent } from './threadQuestions'
import { questionPreview } from './questions'
import { threadQuestionEnd } from './threadQuestions'
import { startedView } from './threadCard'
import { asksPerson, threadLifecycle, threadUiState } from './threadLifecycle'
import {
  REPORT_GLYPHS,
  REPORT_STATES,
  REPORT_STATUS,
  endedEarly,
  reportAsk,
  reportOngoing,
  reportState,
  reportStateLabel,
  reportWords,
  waitAsk,
  type ReportAsk,
  type ReportLive,
  type ReportTone,
} from './threadReport'

type Task = NonNullable<Parameters<typeof startedView>[1]>
type Goal = Parameters<typeof startedView>[2]
type Say = Parameters<typeof startedView>[3]

export interface ThreadRowView {
  glyph: StatusKind
  /** Drawn in place of the glyph where a plain idle circle would not say why the thread rests. */
  mark?: 'waiting' | 'archived'
  /** Set while a thread this card started works: alone, its row says it started, with the state after its title. */
  begun?: true
  /** The state word, already in the reader's language. */
  state: string
  tone: ReportTone
  /** Still going or owed an answer, so it must look brighter than a settled one. */
  ongoing: boolean
  /** What the person is asked for, which the row's action answers. */
  ask: ReportAsk | null
  /**
   * The request `ask` is about, read from the thread itself, so it is gone everywhere the moment it is answered
   * anywhere. Absent for a thread this host does not have and from older hosts.
   */
  request?: ThreadInputRequest
  /**
   * Under the title without opening the row: what it asks, why it failed, or what it came back with. That last is the
   * start of the report the row opens to.
   */
  line?: { text: string; tone: 'warn' | 'bad' | 'muted'; preview?: true }
  /** Quiet words after the state: what a waiting thread waits for. */
  note?: string
  /** The rest of the story behind `note`, for the opened row. */
  detail?: string
}

const firstLine = (text: string | undefined) => {
  const line = text?.split('\n').find((each) => each.trim())
  return line ? questionPreview(line) : ''
}

const PAST: Pick<ThreadRowView, 'glyph' | 'tone' | 'ongoing' | 'ask'> = {
  glyph: 'idle',
  tone: 'muted',
  ongoing: false,
  ask: null,
}

/** What the person was asked for on a card that no longer asks: how that ended, as an English translation key. */
function settledAsk(live: ReportLive | null, question: boolean, outcome: string | undefined): string {
  if (outcome) return threadQuestionEnd(outcome)
  // It asks still, or again, and its newest card says so.
  if (asksPerson(live?.lifecycle.waiting)) return 'Asked you'
  const now = live && threadUiState(live.lifecycle)
  if (now === 'blocked') return 'Blocked'
  if (now === 'paused') return 'Stopped'
  // Without its live state, or ended without having gone on, nobody can say that it was answered.
  if (!now || now === 'failed' || endedEarly(live.lifecycle)) return 'No longer waiting'
  return question ? 'Answered' : 'Continued'
}

/** A report's card as it came, once the thread went on without it or a newer card speaks for the thread. */
function pastReport(
  report: ThreadReportOrigin,
  live: ReportLive | null,
  outcome: string | undefined,
  say: Say,
): ThreadRowView | null {
  const wait = report.lifecycle?.waiting
  if (report.outcome === 'needs-input' || asksPerson(wait)) {
    const question = !wait || (wait.on === 'person' && wait.why === 'input')
    const words = reportWords(report)
    const text = firstLine(words.reason ?? words.message)
    return {
      ...PAST,
      state: say(settledAsk(live, question, outcome)),
      ...(text ? { line: { text, tone: 'muted' } } : {}),
    }
  }
  if (report.outcome !== 'failed' || !live || threadUiState(live.lifecycle) === 'failed') return null
  const why = firstLine(reportWords(report).reason ?? reportWords(report).message)
  return { ...PAST, state: say('Failed'), ...(why ? { line: { text: why, tone: 'muted' } } : {}) }
}

/**
 * How a thread's row stands. The live thread speaks first, so the row changes in place as it works, asks and ends; a
 * thread this host does not have is read from its report, else from what its start said. A thread has one card that asks:
 * its newest. One further up (`older`) and a later one whose need has passed say what became of it, quietly.
 */
export function threadRowView(
  input: {
    thread?: Pick<StartedThread, 'error' | 'pending' | 'host' | 'followed'>
    report?: ThreadReportOrigin
    task?: Task
    goal?: Goal
    question?: Pick<ThreadQuestionEvent, 'open' | 'request'> & { outcome?: string }
    /** Its first card is further up, so this one says what came then. */
    later?: boolean
    /** A newer card further down speaks for the thread. */
    older?: boolean
    /** The thread is no longer on the host it ran on. */
    gone?: boolean
  },
  say: Say,
  now = Date.now(),
): ThreadRowView {
  const { report, task, goal } = input
  const live = task ? { lifecycle: threadLifecycle(task, goal, task.lifecycle) } : null
  const asksNow = asksPerson(live?.lifecycle.waiting)
  const question = input.question?.open && !input.gone ? input.question : undefined
  // A later card tells its own part of the story, except while it is the one that asks.
  // Without the live thread, what its host last said stands, unless its question is known to have ended.
  const unsettled = live ? asksNow : !input.gone && !input.question
  const then = !!input.later && !!report && !question && !(unsettled && !input.older)
  const thread = then ? undefined : input.thread
  // A card that speaks for the thread says how it stands now, unless it ended without going on.
  if (report && (then || input.gone || (!thread && live && endedEarly(live.lifecycle)))) {
    const past = pastReport(report, live, input.question?.outcome, say)
    if (past) return past
  }
  if (then) return threadRowView({ report }, say, now)
  if (input.older && asksNow) return { ...PAST, state: say('Needs you') }
  const waits = !live || asksPerson(live.lifecycle.waiting)
  // Approvals come first in the summary, as they do for `waitAsk`.
  const request = waits ? task?.inputSummary?.requests?.[0] : undefined
  const asked = request
    ? request.kind === 'approval'
      ? ''
      : firstLine(request.title)
    : question && waits
      ? firstLine(question.request.questions[0]?.question || question.request.dependsOn)
      : ''
  const about = request ? { request } : {}
  const words = report ? reportWords(report) : {}
  const why = firstLine(words.reason ?? words.message)
  // What a thread waits for is its question, never the last thing its agent happened to say.
  const wants = asked || firstLine(request?.title) || firstLine(words.reason)
  const result = (settled: boolean) =>
    settled && report?.outcome === 'completed' && why
      ? { line: { text: why, tone: 'muted' as const, preview: true as const } }
      : {}
  if (report && (!thread || !task)) {
    const key = asked ? 'needs-you' : reportState(report, live)
    const ongoing = reportOngoing(key, live)
    const line = key === 'needs-you' ? wants : key === 'failed' ? why : ''
    // A run that ended without finishing says how, never that it waits.
    const ended = key === 'waiting' && !ongoing
    const state = !ended
      ? { label: reportStateLabel(report, key), tone: REPORT_STATES[key].tone }
      : report.unconfirmed
        ? { label: 'Not confirmed', tone: 'muted' as const }
        : report.midWork
          ? { label: 'Stopped mid-work', tone: 'warn' as const }
          : REPORT_STATUS[report.outcome]
    return {
      glyph: REPORT_GLYPHS[key],
      ...(key === 'waiting' && ongoing ? { mark: 'waiting' as const } : {}),
      state: say(state.label),
      tone: state.tone,
      ongoing,
      ask: asked ? 'input' : reportAsk(report, live),
      ...about,
      ...(line ? { line: { text: line, tone: key === 'failed' ? 'bad' : 'warn' } } : result(!ongoing && !live)),
    }
  }
  const view = startedView(thread ?? {}, task, goal, say, now)
  const needsYou = !!asked || view.phase === 'needs-you'
  const failed = view.phase === 'failed'
  const line = needsYou ? wants || view.reason : failed ? firstLine(view.reason) || why : ''
  return {
    glyph: asked ? 'needs-you' : view.glyph,
    ...(!asked && (view.phase === 'waiting' || view.phase === 'archived') ? { mark: view.phase } : {}),
    ...(thread && !thread.followed && !asked && view.phase === 'working' ? { begun: true as const } : {}),
    state: asked ? say('Needs you') : view.status,
    tone: asked ? 'warn' : view.tone,
    ongoing: needsYou || view.ongoing,
    ask: asked ? 'input' : waitAsk(live?.lifecycle.waiting),
    ...about,
    ...(line ? { line: { text: line, tone: failed ? 'bad' : 'warn' } } : result(view.phase === 'finished')),
    ...(view.reason && !needsYou && !failed ? { note: view.reason } : {}),
    ...(view.detail ? { detail: view.detail } : {}),
  }
}

/** What a `request_action` row offers in place of Answer: where to go, then its own answers. */
export interface RowActionRequest {
  sessionId: string
  requestId: string
  place: NonNullable<ThreadInputRequest['open']>
  /** The answer's key, and the answers as the agent reads them ("Done", "I can't"). */
  key: string
  answers: string[]
}

export function rowActionRequest(request: ThreadInputRequest | undefined): RowActionRequest | null {
  if (!request?.open || !request.choices) return null
  return {
    sessionId: request.sessionId,
    requestId: request.requestId,
    place: request.open,
    key: request.choices.key,
    answers: request.choices.options,
  }
}

type PullRequest = TaskPullRequest | TaskPullRequestOther

/** The thread's pull requests in one phrase, for a thread that has settled. */
export interface ThreadRowWork {
  text: string
  tone: ReportTone
  /** Its one pull request, which the phrase opens; with several the phrase opens the list in the row. */
  url?: string
  /** What waits on the person: the one pull request to merge, or how many there are to look at. */
  act?:
    | { kind: 'merge'; url: string }
    | { kind: 'review'; count: number }
    | { kind: 'fix'; why: 'checks' | 'conflicts'; pr: PullRequest }
}

/**
 * Where a settled thread's own pull requests stand, said once. A thread still at work or waiting for an answer says
 * nothing of them: its agent handles its own checks, and what the person has to do comes first. Checks that failed are
 * said only here, when the agent has stopped and no thread is fixing them.
 */
export function threadRowWork(
  thread: { pullRequest?: TaskPullRequest | null } | undefined,
  view: Pick<ThreadRowView, 'ongoing' | 'ask'>,
  say: Say,
): ThreadRowWork | null {
  const first = thread?.pullRequest
  if (!first || view.ongoing || view.ask) return null
  const listed: PullRequest[] = [first, ...(first.others ?? [])]
  const own = listed.filter((pr) => pr.role !== 'reviewer' && pr.state !== 'closed')
  if (!own.length) return null
  const open = own.filter((pr) => pr.state === 'open')
  const broken = open.filter((pr) => !pr.resolving && (pr.checks === 'failure' || pr.stage === 'conflicts'))
  const ready = open.filter((pr) => pr.stage === 'ready' && pr.merging !== 'queued' && pr.merging !== 'auto')
  const one = own.length === 1 && !(first.otherCount && first.otherCount > listed.length - 1) ? own[0]! : null
  const waiting = broken.length + ready.length
  const act: ThreadRowWork['act'] =
    waiting > 1
      ? { kind: 'review', count: waiting }
      : broken.length
        ? { kind: 'fix', why: broken[0]!.stage === 'conflicts' ? 'conflicts' : 'checks', pr: broken[0]! }
        : ready.length
          ? { kind: 'merge', url: ready[0]!.url }
          : undefined
  const tone: ReportTone = broken.length ? 'bad' : open.length ? 'muted' : 'good'
  const more = act ? { act } : {}
  if (one) {
    const words =
      one.state === 'merged'
        ? 'Pull request #{0} merged'
        : one.stage === 'conflicts' && broken.length
          ? 'Pull request #{0} has conflicts'
          : broken.length
            ? 'Checks failed on pull request #{0}'
            : ready.length
              ? 'Pull request #{0} is ready to merge'
              : 'Pull request #{0} is open'
    return { text: say(words, { 0: one.number }), tone, url: one.url, ...more }
  }
  const count = Math.max(own.length, own.length + (first.otherCount ?? 0) - (listed.length - 1))
  const rest = broken.length
    ? say(broken.length === 1 ? '1 needs a fix' : '{0} need a fix', { 0: broken.length })
    : ready.length
      ? say(ready.length === 1 ? '1 is ready to merge' : '{0} are ready to merge', { 0: ready.length })
      : open.length
        ? say('{0} open', { 0: open.length })
        : say('All merged')
  return { text: `${say('{0} pull requests', { 0: count })} · ${rest}`, tone, ...more }
}
