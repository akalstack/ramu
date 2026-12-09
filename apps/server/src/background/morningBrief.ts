import type { Routine, Task } from '@ramu/shared/types'
import { assembleBrief, briefDue, dayKey, type MorningBrief } from '@ramu/shared/morningBrief'
import type { CleanupWeek } from '@ramu/shared/threadCleanup'
import type { NeedsYouNotice } from '@ramu/shared/chat/notices'
import type { BriefAccounts } from '@ramu/shared/briefAccounts'

/** What the brief reads from the host, and how it goes out. */
export interface MorningBriefHost {
  /** The brief's time as `HH:MM`, or `off`. */
  time(): string
  threads(): Promise<Task[]>
  projects(): { id: string; name: string }[]
  results(): Map<string, number>
  /** Threads the host marked archived, whatever their status says now. */
  archived?(): ReadonlySet<string>
  /** A thread's own latest message, for the outcome line of a finished row. */
  reply?(taskId: string): string | null
  routines(): Routine[]
  cleanup(): CleanupWeek | null
  /** The host's notices, whose failing checks, reviews, apps down and plans near their limit the brief lists to fix. */
  notices(): NeedsYouNotice[]
  /** Mail and meetings from the accounts the person chose; absent on hosts without connectors. */
  accounts?: {
    /** Reads them once for the day, before the brief goes out. */
    prepare(day: string, now: number): Promise<void>
    today(day: string): BriefAccounts | null
  }
  getState<T>(key: string, fallback: T): T
  setState(key: string, value: unknown): void
  /** Raises the brief's notice, which reaches the person as every notice does, and clears the day before's. */
  deliver(brief: MorningBrief, previousDay: string | null): void
  dismiss(day: string): void
}

interface BriefState {
  /** The day the last brief went out, and when. */
  day: string | null
  at: number | null
  /** When the brief before it went out. */
  since: number | null
  /** The day whose card the person put away. */
  dismissed: string | null
}

const STATE_KEY = 'morning-brief'
const EMPTY: BriefState = { day: null, at: null, since: null, dismissed: null }
/** A first brief counts what finished in the day before it; assembleBrief never looks further back. */
const DAY = 86_400_000
/** The weekday (Monday) whose brief carries the week's cleanup line. */
const CLEANUP_WEEKDAY = 1

/**
 * The morning brief: once a day at the person's time, the host gathers its own state into a card and a notice. Only
 * the mail of accounts the person chose takes a model call, one per brief. The card reads the current state each time it
 * is shown, counting finished threads from the brief before (at most a day back), each with the outcome its own latest
 * message gives.
 */
export class MorningBriefs {
  constructor(private readonly host: MorningBriefHost) {}

  private state(): BriefState {
    return { ...EMPTY, ...this.host.getState<Partial<BriefState>>(STATE_KEY, {}) }
  }

  /** Sends today's brief when its time has come and it has not gone out yet. */
  async tick(now = Date.now()): Promise<void> {
    const state = this.state()
    const day = briefDue(this.host.time(), now, state.day)
    if (!day) return
    const next: BriefState = { day, at: now, since: state.at ?? now - DAY, dismissed: state.dismissed }
    this.host.setState(STATE_KEY, next)
    await this.host.accounts
      ?.prepare(day, now)
      .catch((error: unknown) => console.error('Reading mail and calendar for the brief:', error))
    const brief = await this.build(next, now)
    if (brief) this.host.deliver(brief, state.day)
  }

  /** Today's brief as it stands now; null before it went out, after the person put it away, or with the brief off. */
  async today(now = Date.now()): Promise<MorningBrief | null> {
    const state = this.state()
    if (this.host.time() === 'off' || state.day !== dayKey(now) || state.dismissed === state.day) return null
    // An account chosen after the brief went out is read now; the card shows it on its next look.
    if (this.host.accounts && !this.host.accounts.today(state.day))
      void this.host.accounts
        .prepare(state.day, now)
        .catch((error: unknown) => console.error('Reading mail and calendar for the brief:', error))
    return this.build(state, now)
  }

  dismiss(day: string): void {
    this.host.setState(STATE_KEY, { ...this.state(), dismissed: day })
    this.host.dismiss(day)
  }

  private async build(state: BriefState, now: number): Promise<MorningBrief | null> {
    if (!state.day || state.at === null) return null
    return assembleBrief({
      day: state.day,
      at: state.at,
      since: state.since ?? state.at - DAY,
      now,
      tasks: await this.host.threads(),
      projects: this.host.projects(),
      results: this.host.results(),
      routines: this.host.routines(),
      cleanup: new Date(state.at).getDay() === CLEANUP_WEEKDAY ? this.host.cleanup() : null,
      notices: this.host.notices(),
      accounts: this.host.accounts?.today(state.day) ?? null,
      ...(this.host.archived ? { archived: this.host.archived() } : {}),
      ...(this.host.reply ? { reply: (taskId: string) => this.host.reply!(taskId) } : {}),
    })
  }
}
