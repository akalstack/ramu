// Every reachable host's morning brief as one compact card: a one-line summary, the few newest finished threads, the
// host's alerts, mail and meetings, today's routines and one cleanup line, so several hosts never stack several cards.
import { briefAlerts, briefEmpty, type BriefAlert, type BriefItem, type MorningBrief } from './morningBrief'
import type { CleanupWeek } from './threadCleanup'

/** Finished threads the card lists before pointing to the Done list. */
export const COMBINED_FINISHED_ROWS = 3

export interface HostBrief {
  host: string
  brief: MorningBrief
}

export interface CombinedBrief {
  /** Each host's brief day, so putting the card away puts it away on every host. */
  days: { host: string; day: string }[]
  /** How many hosts' briefs are in it. */
  hosts: number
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
  return {
    days: shown.map(({ host, brief }) => ({ host, day: brief.day })),
    hosts: shown.length,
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
