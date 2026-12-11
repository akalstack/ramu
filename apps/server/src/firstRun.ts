import {
  firstRunView,
  markMet,
  markStep,
  type FirstRunFacts,
  type FirstRunRecord,
  type FirstRunStep,
  type FirstRunView,
} from '@ramu/shared/firstRun'
import { connectedCount, type ProviderStatus } from '@ramu/shared/providers/providers'

const RECORD = 'first-run'
/** Set when setup was finished or skipped; also by released apps, which keep calling `onboarding.complete`. */
const COMPLETED = 'onboarding-completed'

export interface FirstRunDeps {
  getAppState<T>(key: string, fallback: T): T
  setAppState(key: string, value: unknown): void
  providerStatus(): Promise<Pick<ProviderStatus, 'enabled' | 'installed' | 'signIn'>[]>
  projectCount(): number
  threadCount(): number
  /** Whether setup may show on this host at all; test hosts with a fake agent keep it out of the way. */
  allowed: boolean
  now?: () => number
}

/**
 * The host's first-run record: when setup began, when each step was done or skipped, and when it finished. Steps the
 * host already satisfies are marked as soon as setup looks, so a signed-in agent needs no click.
 */
export class FirstRun {
  constructor(private readonly deps: FirstRunDeps) {}

  private get now() {
    return (this.deps.now ?? Date.now)()
  }

  private record() {
    return this.deps.getAppState<FirstRunRecord | null>(RECORD, null)
  }

  private save(record: FirstRunRecord) {
    this.deps.setAppState(RECORD, record)
  }

  private async facts(): Promise<FirstRunFacts> {
    const statuses = await this.deps.providerStatus().catch(() => [])
    return {
      providers: connectedCount(statuses),
      projects: this.deps.projectCount(),
      threads: this.deps.threadCount(),
    }
  }

  /** Setup shows on its own until it is finished, on a host with no projects yet or one where it already began. */
  private needed(record: FirstRunRecord | null, facts: FirstRunFacts) {
    return (
      this.deps.allowed &&
      !this.deps.getAppState(COMPLETED, false) &&
      !record?.finishedAt &&
      (record !== null || facts.projects === 0)
    )
  }

  async view(): Promise<FirstRunView> {
    const facts = await this.facts()
    let record = this.record()
    const needed = this.needed(record, facts)
    if (needed) {
      const now = this.now
      const next = markMet(record ?? { startedAt: now, steps: {} }, facts, now)
      if (next !== record) this.save(next)
      record = next
    }
    return firstRunView(record, facts, needed)
  }

  async mark(step: FirstRunStep, skipped = false): Promise<FirstRunView> {
    const record = this.record()
    if (record && !record.finishedAt) this.save(markStep(record, step, this.now, skipped))
    return this.view()
  }

  /** Finished, or skipped as a whole: setup no longer shows on its own, and Help still opens it. */
  async finish(): Promise<FirstRunView> {
    const record = this.record()
    if (record && !record.finishedAt) this.save({ ...record, finishedAt: this.now })
    this.deps.setAppState(COMPLETED, true)
    return this.view()
  }
}
