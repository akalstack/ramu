import { mergeInputSummaries } from '@ramu/shared/chat/inputSummary'
import { quickCheckState } from '@ramu/shared/chat/goalHistory'
import type { Identity } from '@ramu/shared/identities'
import type { AgentEvent, AgentSettings, Task, TaskPullRequest, ThreadHold, UsageReading } from '@ramu/shared/types'
import { usageAppliesTo } from '@ramu/shared/providers/usageScope'
import { usageEndsAt, usageHit } from '@ramu/shared/usage/limits'
import { NO_PROJECT, goalTurnLimit } from '@ramu/shared/types'
import {
  cardChangeable,
  cardOwner,
  changedFiles,
  deployState,
  observedChecks,
  unobservedClaims,
  type WorkCard,
  type WorkCardAnswer,
} from '@ramu/shared/workCards'
import { threadStarter } from '@ramu/shared/workThreads'
import type { AgentService } from '../agent'
import type { ReviewService } from '../review/reviews'
import type { Workspace } from '../workspace/workspace'
import { providerAccountId } from '../providers/providerBinaries'
import type { ThreadService } from './threads'

/** What a card is read from on this host. */
export interface WorkCardHost {
  workspace: Pick<Workspace, 'getTask' | 'listProjects'>
  agents: Pick<
    AgentService,
    'list' | 'eventsOfKinds' | 'eventsStamp' | 'currentStep' | 'getGoal' | 'goalPreferences' | 'configure'
  >
  reviews: Pick<ReviewService, 'list'>
  threads: Pick<ThreadService, 'movedTo' | 'remoteThread' | 'moveToProject' | 'editParked' | 'checkoutFiles' | 'parked'>
  identity: (projectId: string) => Identity | null
  routineName: (routineId: string) => string
  pullRequest: (task: Task) => TaskPullRequest | null
  hostName: () => string
  /** What the thread waits for on this host now, if anything. */
  hold: (taskId: string) => ThreadHold | null
  /** Every login's plan usage, to say when a waiting thread's model is at its limit. */
  usage?: () => UsageReading[]
}

const WORKING = new Set(['starting', 'running'])

/** The only kinds a card reads: checks from tool calls and their results, and production deploy approvals. */
const CARD_KINDS = ['tool-use', 'tool-result', 'permission-request', 'request-resolved'] as const
/** Sessions whose card events are kept between reads; a card is read every few seconds while its thread works. */
const KEPT_SESSIONS = 64

/**
 * Work cards in the chat that started each thread, built from this host's state with no model call: the thread's
 * Changes, its tool calls' exit codes, its goal's report checked against both, its pull request and deploy.
 */
export class WorkCards {
  constructor(private readonly host: WorkCardHost) {}

  private readonly kept = new Map<string, { stamp: string; events: AgentEvent[] }>()

  /** A session's card events, read again only once its transcript changed since the last read. */
  private cardEvents(sessionId: string): AgentEvent[] {
    const stamp = this.host.agents.eventsStamp(sessionId)
    const kept = this.kept.get(sessionId)
    if (kept?.stamp === stamp) return kept.events
    const events = this.host.agents.eventsOfKinds(sessionId, CARD_KINDS)
    this.kept.delete(sessionId)
    this.kept.set(sessionId, { stamp, events })
    if (this.kept.size > KEPT_SESSIONS) this.kept.delete(this.kept.keys().next().value!)
    return events
  }

  private lookup = (taskId: string): Task | undefined => {
    try {
      return this.host.workspace.getTask(taskId)
    } catch {
      return undefined
    }
  }

  /** A thread's card, following a move; a thread this host started on another host says where it lives. */
  async read(threadId: string): Promise<WorkCardAnswer> {
    const remote = this.host.threads.remoteThread(threadId)
    if (remote) return { elsewhere: remote }
    return { card: await this.card(this.host.threads.movedTo(threadId)) }
  }

  private async card(taskId: string): Promise<WorkCard> {
    const task = this.host.workspace.getTask(taskId)
    const sessions = this.host.agents.list(taskId)
    const mains = sessions.filter((session) => !session.parentId)
    const latest = mains.at(-1)
    const events = mains.flatMap((session) => this.cardEvents(session.id))
    // Each session lists its turns newest first; the card folds them oldest first.
    const files = changedFiles(sessions.flatMap((session) => this.host.reviews.list(session.id).reverse()))
    const checks = observedChecks(events)
    const goal = latest ? this.host.agents.getGoal(latest.id) : null
    const working = !!latest && WORKING.has(latest.state)
    const project = this.host.workspace.listProjects().find((entry) => entry.id === task.projectId)
    const identity = task.projectId === NO_PROJECT ? null : this.host.identity(task.projectId)
    // Files a command or script changed are not in Changes, but the checkout shows them; a report naming one is right.
    const evidence = goal?.evidence ?? goal?.claim?.evidence
    const seen = evidence?.changedFiles.length ? await this.host.threads.checkoutFiles(taskId) : []
    // A thread whose agent has not started says from the start what it will run with and what it waits for.
    const parked = latest ? null : this.host.threads.parked(taskId)
    return {
      taskId,
      sessionId: latest?.id ?? null,
      job: task.title,
      owner: cardOwner(threadStarter(task, this.lookup), this.host.routineName),
      project: { id: task.projectId, name: task.projectId === NO_PROJECT ? '' : (project?.name ?? task.projectId) },
      identity: identity ? { id: identity.id, name: identity.name, color: identity.color } : null,
      host: this.host.hostName(),
      settings: latest?.settings ?? parked?.settings ?? null,
      state: task.status,
      working,
      step: working && latest ? this.host.agents.currentStep(latest.id, latest.state) : null,
      files,
      checks,
      pullRequest: this.host.pullRequest(task),
      deploy: deployState(events),
      unobserved: unobservedClaims(evidence, files, checks, seen),
      waiting: mergeInputSummaries(sessions.map((session) => session.inputSummary)),
      changeable: cardChangeable(task, files),
      goal: goal
        ? {
            objective: goal.objective,
            status: goal.status,
            checked: goal.check ? goal.check.ok : null,
            quick: quickCheckState(goal),
            turns: goal.turns,
            limit: goalTurnLimit(goal, this.host.agents.goalPreferences()),
          }
        : null,
      hold: this.host.hold(taskId),
      startsAfter:
        parked?.waiting.kind === 'thread' ? { taskId: parked.waiting.taskId, title: parked.waiting.title } : null,
      limit: task.waitingUntil ? { until: task.waitingUntil } : parked ? this.startLimit(parked.settings) : null,
      lastActiveAt: task.lastActiveAt,
    }
  }

  /** The limit the model a waiting thread starts with is at, if any: the one that lifts last holds it. */
  private startLimit(settings: AgentSettings): { until: number | null } | null {
    const now = Date.now()
    const hit = (this.host.usage?.() ?? []).filter(
      (reading) =>
        reading.provider === settings.provider &&
        // Without a login of its own it starts on the provider's current one.
        (reading.accountId ?? 'default') === (settings.accountId ?? providerAccountId(settings.provider)) &&
        usageAppliesTo(reading, settings.model) &&
        usageHit(reading, now),
    )
    if (!hit.length) return null
    const ends = hit.map(usageEndsAt)
    return { until: ends.every((end) => end !== undefined) ? Math.max(...(ends as number[])) : null }
  }

  /**
   * The card's Change: another project moves the work there in one step, with the model and access given; otherwise the
   * model and access apply to the thread's agent, or to its start while it waits. Only before the thread changed files.
   */
  async change(threadId: string, change: { projectId?: string; settings?: AgentSettings }): Promise<WorkCard> {
    const card = await this.card(this.host.threads.movedTo(threadId))
    if (!card.changeable)
      throw new Error('This thread has already changed files, so it stays where it is. Start a new thread instead.')
    if (change.projectId && change.projectId !== card.project.id) {
      const started = await this.host.threads.moveToProject(card.taskId, change.projectId, change.settings)
      return this.card(started.taskId)
    }
    if (change.settings) {
      if (card.sessionId) await this.host.agents.configure(card.sessionId, change.settings)
      else this.host.threads.editParked(card.taskId, { settings: change.settings })
    }
    return this.card(card.taskId)
  }
}
