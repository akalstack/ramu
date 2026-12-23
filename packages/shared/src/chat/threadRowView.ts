// What a started or reported thread's one compact row says, the same on the desktop and the phone: its state, the words
// that must be read without opening the row, and the pull request beside it.
import type { StatusKind } from '../tokens'
import type { StartedThread, ThreadReportOrigin } from '../types'
import type { ThreadQuestionEvent } from './threadQuestions'
import { PULL_REQUEST_STAGE_LABEL } from '../pullRequests'
import { questionPreview } from './questions'
import { startedView } from './threadCard'
import { asksPerson, threadLifecycle } from './threadLifecycle'
import {
  REPORT_GLYPHS,
  REPORT_STATES,
  REPORT_STATUS,
  reportAsk,
  reportOngoing,
  reportState,
  reportStateLabel,
  reportWords,
  waitAsk,
  type reportDelivery,
  type reportPullRequests,
  type ReportAsk,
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
  /** Under the title without opening the row: what it asks, or why it failed. */
  line?: { text: string; tone: 'warn' | 'bad' }
  /** Quiet words after the state: what a waiting thread waits for. */
  note?: string
  /** The rest of the story behind `note`, for the opened row. */
  detail?: string
}

const firstLine = (text: string | undefined) => {
  const line = text?.split('\n').find((each) => each.trim())
  return line ? questionPreview(line) : ''
}

/**
 * How a thread's row stands. The live thread speaks first, so the row changes in place as it works, asks and ends; a
 * thread this host does not have is read from its report, else from what its start said.
 */
export function threadRowView(
  input: {
    thread?: Pick<StartedThread, 'error' | 'pending' | 'host' | 'followed'>
    report?: ThreadReportOrigin
    task?: Task
    goal?: Goal
    question?: Pick<ThreadQuestionEvent, 'open' | 'request'>
  },
  say: Say,
  now = Date.now(),
): ThreadRowView {
  const { thread, report, task, goal } = input
  const live = task ? { lifecycle: threadLifecycle(task, goal, task.lifecycle) } : null
  const question = input.question?.open ? input.question : undefined
  const asked =
    question && (!live || asksPerson(live.lifecycle.waiting))
      ? firstLine(question.request.dependsOn || question.request.questions[0]?.question)
      : ''
  const words = report ? reportWords(report) : {}
  const why = firstLine(words.reason ?? words.message)
  if (report && (!thread || !task)) {
    const key = asked ? 'needs-you' : reportState(report, live)
    const ongoing = reportOngoing(key, live)
    const line = key === 'needs-you' ? asked || why : key === 'failed' ? why : ''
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
      ...(line ? { line: { text: line, tone: key === 'failed' ? 'bad' : 'warn' } } : {}),
    }
  }
  const view = startedView(thread ?? {}, task, goal, say, now)
  const needsYou = !!asked || view.phase === 'needs-you'
  const failed = view.phase === 'failed'
  const line = needsYou ? asked || view.reason || why : failed ? firstLine(view.reason) || why : ''
  return {
    glyph: asked ? 'needs-you' : view.glyph,
    ...(!asked && (view.phase === 'waiting' || view.phase === 'archived') ? { mark: view.phase } : {}),
    ...(thread && !thread.followed && !asked && view.phase === 'working' ? { begun: true as const } : {}),
    state: asked ? say('Needs you') : view.status,
    tone: asked ? 'warn' : view.tone,
    ongoing: needsYou || view.ongoing,
    ask: asked ? 'input' : waitAsk(live?.lifecycle.waiting),
    ...(line ? { line: { text: line, tone: failed ? 'bad' : 'warn' } } : {}),
    ...(view.reason && !needsYou && !failed ? { note: view.reason } : {}),
    ...(view.detail ? { detail: view.detail } : {}),
  }
}

/** The pull request beside a thread's title: its number, and one phrase on its checks or where it stands. */
export interface ThreadRowPullRequest {
  text: string
  url: string
  status: string
  tone: ReportTone
  /** Set when `status` is about its checks, which a row draws as the checks chip instead. */
  checks?: ReturnType<typeof reportPullRequests>[number]['checks']
  /** Everything known of it, for a hover and a screen reader. */
  label: string
}

/** Each open pull request with its checks, else the one the work was delivered in. */
export function threadRowPullRequests(
  delivery: ReturnType<typeof reportDelivery>,
  prs: ReturnType<typeof reportPullRequests>,
  say: Say,
): ThreadRowPullRequest[] {
  if (prs.length)
    return prs.map((pr) => {
      const words = pr.status.map((key) => say(key))
      const blocked = pr.status.at(-1) === PULL_REQUEST_STAGE_LABEL.conflicts
      return {
        text: `#${pr.number}`,
        url: pr.url,
        // Conflicts block it whatever its checks say.
        status: (blocked ? words.at(-1) : words[0]) ?? '',
        ...(pr.checks && !blocked ? { checks: pr.checks } : {}),
        tone: pr.tone,
        label: [`#${pr.number}`, ...words].join(' · '),
      }
    })
  if (delivery?.link?.kind !== 'url') return []
  const { text, url } = delivery.link
  return [{ text, url, status: delivery.text, tone: delivery.tone, label: `${text} · ${delivery.text}` }]
}
