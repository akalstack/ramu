import type { Routine, Task } from './types'
import { buildNeedsYou, needsYouBlocker, type NeedsYouBlockerKind, type NeedsYouChat } from './needsYou'
import type { CleanupWeek } from './threadCleanup'
import { noticeAction, type NeedsYouNotice, type NoticeAction } from './chat/notices'
import type { BriefAccounts } from './briefAccounts'

// The morning brief: at the time the person chose, the host gathers what finished, what waits on them, what runs and
// today's routines from its own state. Every fact comes from the host, never from a model.

/** A time of day as `HH:MM`, or `off`. */
export const BRIEF_TIME = /^(off|([01]\d|2[0-3]):[0-5]\d)$/
/** The times Settings and setup offer for the brief; a time set another way is offered beside them. */
export const BRIEF_TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00']
/** The offered times, with `current` among them when it is a time of its own, in order. */
export const briefTimes = (current: string) =>
  BRIEF_TIMES.includes(current) || current === 'off' ? BRIEF_TIMES : [...BRIEF_TIMES, current].sort()
/** Rows each part of the card shows; the counts say how many more there are. */
export const BRIEF_ITEMS = 5

/** Minutes after midnight for a brief time, or null when the brief is off or the value is not a time. */
export function briefMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/** The local calendar day of `at`, as `YYYY-MM-DD`. */
export function dayKey(at: number): string {
  const date = new Date(at)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Today's brief once its time has come and it has not gone out yet today: its day, else null. */
export function briefDue(time: string, now: number, lastDay: string | null): string | null {
  const minutes = briefMinutes(time)
  if (minutes === null) return null
  const day = dayKey(now)
  if (day === lastDay) return null
  const date = new Date(now)
  return date.getHours() * 60 + date.getMinutes() >= minutes ? day : null
}

/** One thread on the card, with what it is about; **Open** opens it. */
export interface BriefItem {
  taskId: string
  title: string
  project: string | null
  at: number
  kind: 'finished' | 'failed' | 'waiting' | 'pull-request' | 'running'
  /** What a waiting thread needs from the person. */
  blocker?: NeedsYouBlockerKind
}

/**
 * Something the host saw for itself that needs the person, such as a failing check on their pull request, with the one
 * action that deals with it (**Fix it** starts a thread). It is the host's own notice, so acting on it clears that too.
 */
export interface BriefAlert {
  /** The notice's id. */
  id: string
  kind: 'check' | 'review' | 'incident' | 'usage'
  title: string
  body: string
  at: number
  url?: string
  projectId?: string
  taskId?: string
  action: NoticeAction | null
}

const ALERT_KINDS: ReadonlySet<string> = new Set(['check', 'review', 'incident', 'usage'])

export interface BriefPart {
  items: BriefItem[]
  /** Every thread in this part, shown or not. */
  count: number
}

export interface MorningBrief {
  /** The day it is for, `YYYY-MM-DD` on the host. */
  day: string
  /** When it went out. */
  at: number
  /** When the brief before it went out; what finished is counted from here. */
  since: number
  finished: BriefPart
  /** What the host saw that needs the person, newest first, each with its fix. */
  alerts: BriefAlert[]
  waiting: BriefPart
  running: BriefPart
  /** Routines that run later today, soonest first. */
  routines: { routineId: string; name: string; at: number }[]
  /** What cleanup did this week, on the brief's weekly day; null otherwise or when it did nothing. */
  cleanup: CleanupWeek | null
  /**
   * Mail and meetings from the accounts the person chose for the brief; null with none chosen or signed in, or before
   * this morning's read finished. Absent from hosts without it.
   */
  accounts?: BriefAccounts | null
}

/** A thread as the Needs you queue reads it, so the brief and the queue agree on what waits. */
function chatOf(task: Task): NeedsYouChat {
  const state = task.executionState
  const waits = state === 'needs-input' || !!task.inputSummary?.count
  return {
    id: task.id,
    taskId: task.id,
    computerId: '',
    status:
      task.status === 'archived'
        ? 'archived'
        : waits
          ? 'needs-input'
          : state === 'running' || state === 'starting'
            ? 'running'
            : state === 'failed'
              ? 'failed'
              : task.status,
    inputSummary: task.inputSummary ?? null,
    goalState: task.goalState ?? null,
    helperSummary: task.helperSummary ?? null,
    lastActiveAt: task.lastActiveAt,
    sessionId: task.id,
    doneAt: task.doneAt ?? null,
    pullRequest: task.pullRequest ?? null,
  }
}

const part = (items: BriefItem[]): BriefPart => ({
  items: items.slice(0, BRIEF_ITEMS),
  count: items.length,
})

/**
 * The brief from the host's threads (as `tasks.list` gives them), its routines and when each thread's last result came.
 * Reading it again later in the day gives the same finished threads and the current waiting and running ones.
 */
export function assembleBrief(input: {
  day: string
  at: number
  since: number
  now: number
  tasks: Task[]
  projects: { id: string; name: string }[]
  /** When each thread's last result came. */
  results: Map<string, number>
  routines: Pick<Routine, 'id' | 'name' | 'state' | 'nextRunAt'>[]
  cleanup: CleanupWeek | null
  /** The host's notices; those about something that needs the person become the brief's alerts. */
  notices?: NeedsYouNotice[]
  accounts?: BriefAccounts | null
}): MorningBrief {
  const tasks = input.tasks.filter((task) => task.kind !== 'ramu-chat')
  const byId = new Map(tasks.map((task) => [task.id, task]))
  const project = (task: Task) => input.projects.find((entry) => entry.id === task.projectId)?.name ?? null
  const item = (taskId: string, kind: BriefItem['kind'], at: number, blocker?: NeedsYouBlockerKind): BriefItem => {
    const task = byId.get(taskId)!
    return { taskId, title: task.title, project: project(task), at, kind, ...(blocker ? { blocker } : {}) }
  }
  const model = buildNeedsYou({ chats: tasks.map(chatOf), now: input.now })
  const waitingIds = new Set<string>()
  const waiting: BriefItem[] = []
  for (const chat of model.waiting) {
    waitingIds.add(chat.taskId)
    waiting.push(item(chat.taskId, 'waiting', chat.lastActiveAt, needsYouBlocker(chat)?.kind))
  }
  for (const [list, kind] of [
    [model.failed, 'failed'],
    [model.pullRequests, 'pull-request'],
  ] as const)
    for (const chat of list)
      if (!waitingIds.has(chat.taskId)) {
        waitingIds.add(chat.taskId)
        waiting.push(item(chat.taskId, kind, chat.lastActiveAt))
      }
  const runningIds = new Set(model.running.map((chat) => chat.taskId))
  const running = model.running.map((chat) => item(chat.taskId, 'running', chat.lastActiveAt))
  const finished = tasks
    .flatMap((task) => {
      const at = Math.max(input.results.get(task.id) ?? 0, task.doneAt ?? 0)
      return task.status !== 'archived' &&
        at > input.since &&
        at <= input.now &&
        !waitingIds.has(task.id) &&
        !runningIds.has(task.id)
        ? [item(task.id, 'finished', at)]
        : []
    })
    .sort((a, b) => b.at - a.at)
  const end = new Date(input.now)
  end.setHours(24, 0, 0, 0)
  const routines = input.routines
    .filter(
      (routine) =>
        routine.state === 'active' &&
        routine.nextRunAt !== null &&
        routine.nextRunAt >= input.now &&
        routine.nextRunAt < end.getTime(),
    )
    .map((routine) => ({ routineId: routine.id, name: routine.name, at: routine.nextRunAt! }))
    .sort((a, b) => a.at - b.at)
  const alerts = (input.notices ?? [])
    .filter((notice) => ALERT_KINDS.has(notice.kind))
    .sort((a, b) => b.at - a.at)
    .slice(0, BRIEF_ITEMS)
    .map((notice): BriefAlert => ({
      id: notice.id,
      kind: notice.kind as BriefAlert['kind'],
      title: notice.title,
      body: notice.body,
      at: notice.at,
      ...(notice.url ? { url: notice.url } : {}),
      ...(notice.projectId ? { projectId: notice.projectId } : {}),
      ...(notice.taskId ? { taskId: notice.taskId } : {}),
      action: noticeAction(notice),
    }))
  return {
    day: input.day,
    at: input.at,
    since: input.since,
    finished: part(finished),
    alerts,
    waiting: part(waiting),
    running: part(running),
    routines,
    cleanup: input.cleanup,
    accounts: input.accounts ?? null,
  }
}

/** The brief as one line for its notice, in English like every notice the host writes; the card itself is translated. */
export function briefLine(brief: MorningBrief): string {
  const fixes = brief.alerts.filter((alert) => alert.action === 'fix').length
  const replies = brief.accounts?.items.filter((item) => item.kind === 'reply').length ?? 0
  const meetings = brief.accounts?.items.filter((item) => item.kind === 'meeting').length ?? 0
  const parts = [
    fixes ? `${fixes} to fix` : '',
    replies ? `${replies} ${replies === 1 ? 'email' : 'emails'} to answer` : '',
    meetings ? `${meetings} ${meetings === 1 ? 'meeting' : 'meetings'} to check` : '',
    brief.finished.count ? `${brief.finished.count} finished` : '',
    brief.waiting.count ? `${brief.waiting.count} ${brief.waiting.count === 1 ? 'waits' : 'wait'} on you` : '',
    brief.running.count ? `${brief.running.count} running` : '',
    brief.routines.length
      ? `${brief.routines.length} ${brief.routines.length === 1 ? 'routine' : 'routines'} today`
      : '',
  ].filter(Boolean)
  return parts.length ? parts.join(' · ') : 'Nothing waits on you'
}

/**
 * The alerts the card shows. A live address that stopped answering has its own section on Needs you, with its own
 * actions, so the card leaves it there.
 */
export const briefAlerts = (brief: MorningBrief) => brief.alerts.filter((alert) => alert.kind !== 'incident')

/**
 * Whether the card has anything to show. What waits on the person is listed live right below the card on Needs you,
 * so the card leaves it out and does not count it.
 */
export const briefEmpty = (brief: MorningBrief) =>
  !brief.finished.count &&
  !briefAlerts(brief).length &&
  !brief.running.count &&
  !brief.routines.length &&
  !brief.cleanup &&
  !brief.accounts?.items.length &&
  !brief.accounts?.failed.length
