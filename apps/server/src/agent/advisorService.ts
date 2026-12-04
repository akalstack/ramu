import type { FallbackStep, AppPreferences } from '@ramu/shared/types'
import { nativeAdvisorModel } from './nativeFeatures'
import { isReadOnlyThread } from './readOnlyThreads'
import type { SessionStore } from './sessionStore'
import type { Db } from '../db'

/** What AdvisorService needs from the rest of the service. */
export interface AdvisorServiceHost extends Pick<SessionStore, 'get'> {
  preferences(): AppPreferences | undefined
}

/**
 * Which advisor serves a chat. On the chat's own provider, a provider with an advisor of its own (Claude Code's
 * `advisorModel`) serves it inside the session; on any other model, the `advisor` tool starts a read-only review
 * thread that reports back (`ThreadService.advise`).
 */
export class AdvisorService {
  constructor(
    private readonly host: AdvisorServiceHost,
    private readonly db: Db,
  ) {}

  /** Whether the advisor setting is on. While it is, Claude Code's own advisor follows it in every Ramu Claude chat. */
  private advisorOn(): boolean {
    const advisor = this.host.preferences()?.advisor
    return !!advisor?.enabled && !!advisor.step
  }

  /**
   * The advisor step a chat consults through Ramu's `advisor` tool: main chats only, not a read-only thread (which may
   * be advising another), and not when the provider's own advisor serves it.
   */
  advisorStep(id: string): FallbackStep | null {
    const s = this.host.get(id)
    if (!this.advisorOn() || s.parentId || isReadOnlyThread(this.db, s.taskId) || this.nativeAdvisor(id)) return null
    return this.host.preferences()!.advisor.step
  }

  /** The model for the provider's own advisor, when it serves the configured advisor step in a thread that may change things. */
  private nativeAdvisor(id: string): string | null {
    const s = this.host.get(id)
    return isReadOnlyThread(this.db, s.taskId) ? null : nativeAdvisorModel(this.host.preferences(), s)
  }

  /**
   * Claude Code's `advisorModel` for a chat: the configured model when its own advisor serves the step, empty (off) while
   * a review thread on another model advises, and unset otherwise so the person's own Claude setting applies.
   */
  claudeAdvisorModel(id: string): string | undefined {
    return this.nativeAdvisor(id) ?? (this.advisorOn() ? '' : undefined)
  }
}
