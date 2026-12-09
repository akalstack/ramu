// Every reachable host's morning brief as one compact card: a one-line summary, what needs the person first (threads
// waiting on them and the hosts' alerts), then the few newest finished threads, mail and meetings, today's routines and
// one cleanup line, so several hosts never stack several cards.
import { briefAlerts, briefEmpty, type BriefAlert, type BriefItem, type MorningBrief } from './morningBrief'
import type { CleanupWeek } from './threadCleanup'

/** Finished threads the card lists before pointing to the full list. */
export const COMBINED_FINISHED_ROWS = 3
/** Threads waiting on the person the card lists before pointing to Needs you. */
export const COMBINED_WAITING_ROWS = 3

export interface HostBrief {
  host: string
  brief: MorningBrief
}

export interface CombinedBrief {
  /** Each host's brief day, so putting the card away puts it away on every host. */
  days: { host: string; day: string }[]
  /** How many hosts' briefs are in it. */
  hosts: number
  /** Threads that wait on the person (a question, an approval, a failure, a pull request), longest waiting first. */
  waiting: { host: string; item: BriefItem }[]
  waitingCount: number
  finished: { host: string; item: BriefItem }[]
  finishedCount: number
  runningCount: number
  alerts: { host: string; alert: BriefAlert }[]
  routines: { host: string; routine: MorningBrief['routines'][number] }[]
  /** Mail and meetings, per host, since each host reads its own accounts. */
  accounts: { host: string; accounts: NonNullable<MorningBrief['accounts']> }[]
  /** What cleanup did this week across the hosts, as one line; the hosts with archived threads **Undo** brings back. */
  cleanup: (CleanupWeek & { undoHosts: string[] }) | null
}

/** One card from the briefs of the hosts given, or null when none has anything to show. */
export function combineBriefs(entries: readonly HostBrief[]): CombinedBrief | null {
  const shown = entries.filter((entry) => !briefEmpty(entry.brief))
  if (!shown.length) return null
  const finished = shown
    .flatMap(({ host, brief }) => brief.finished.items.map((item) => ({ host, item })))
    .sort((a, b) => b.item.at - a.item.at)
  const weeks = shown.flatMap(({ host, brief }) => (brief.cleanup ? [{ host, week: brief.cleanup }] : []))
  // Each host's waiting rows keep Needs you's order; across hosts, a question or approval comes before a failure or a
  // pull request, then the oldest first.
  const rank = (item: BriefItem) => (item.kind === 'waiting' ? 0 : item.kind === 'failed' ? 1 : 2)
  const waiting = shown
    .flatMap(({ host, brief }) => brief.waiting.items.map((item) => ({ host, item })))
    .sort((a, b) => rank(a.item) - rank(b.item) || a.item.at - b.item.at)
  return {
    days: shown.map(({ host, brief }) => ({ host, day: brief.day })),
    hosts: shown.length,
    waiting: waiting.slice(0, COMBINED_WAITING_ROWS),
    waitingCount: shown.reduce((sum, { brief }) => sum + brief.waiting.count, 0),
    finished: finished.slice(0, COMBINED_FINISHED_ROWS),
    finishedCount: shown.reduce((sum, { brief }) => sum + brief.finished.count, 0),
    runningCount: shown.reduce((sum, { brief }) => sum + brief.running.count, 0),
    alerts: shown
      .flatMap(({ host, brief }) => briefAlerts(brief).map((alert) => ({ host, alert })))
      .sort((a, b) => b.alert.at - a.alert.at),
    routines: shown
      .flatMap(({ host, brief }) => brief.routines.map((routine) => ({ host, routine })))
      .sort((a, b) => a.routine.at - b.routine.at),
    accounts: shown.flatMap(({ host, brief }) =>
      brief.accounts && (brief.accounts.items.length || brief.accounts.failed.length)
        ? [{ host, accounts: brief.accounts }]
        : [],
    ),
    cleanup: weeks.length
      ? {
          archived: sum(weeks, 'archived'),
          deleted: sum(weeks, 'deleted'),
          worktrees: sum(weeks, 'worktrees'),
          bytes: sum(weeks, 'bytes'),
          undoable: sum(weeks, 'undoable'),
          lowDisk: weeks.some(({ week }) => week.lowDisk),
          undoHosts: weeks.filter(({ week }) => week.undoable > 0).map(({ host }) => host),
        }
      : null,
  }
}

const sum = (weeks: { week: CleanupWeek }[], key: 'archived' | 'deleted' | 'worktrees' | 'bytes' | 'undoable') =>
  weeks.reduce((total, { week }) => total + week[key], 0)

/** One part of the card's summary line: an English catalog key and its values, which each app translates. */
export interface BriefSummaryPart {
  label: string
  values: Record<string, number>
}

/**
 * The card's one line, in the order the card lists them: "1 needs you · 3 to fix · 4 finished since yesterday · 2
 * running". Finished counts what finished since the last brief, at most a day back, so it reads apart from the threads
 * still ready for review.
 */
export function briefSummary(card: CombinedBrief): BriefSummaryPart[] {
  // What has a Fix it; usage and review alerts are there to read and open, not to fix.
  const fixes = card.alerts.filter(({ alert }) => alert.action === 'fix').length
  const parts: (BriefSummaryPart | null)[] = [
    card.waitingCount
      ? { label: card.waitingCount === 1 ? '{0} needs you' : '{0} need you', values: { 0: card.waitingCount } }
      : null,
    fixes ? { label: '{0} to fix', values: { 0: fixes } } : null,
    card.finishedCount ? { label: '{0} finished since yesterday', values: { 0: card.finishedCount } } : null,
    card.runningCount ? { label: '{0} running', values: { 0: card.runningCount } } : null,
  ]
  return parts.filter((part): part is BriefSummaryPart => part !== null)
}
