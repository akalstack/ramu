import { randomUUID } from 'node:crypto'
import { customAgentHandle, runWhenOf, type CustomAgent, type CustomAgentTrigger } from '@ramu/shared/customAgents'
import { parseTaskReport } from '@ramu/shared/chat/agentTasks'
import { translate } from '@ramu/shared/i18n'
import { providerName } from '@ramu/shared/providers/providers'
import type { AgentEvent, AgentQuestion, AgentSessionInfo, AppPreferences } from '@ramu/shared/types'
import type { SubagentInput, SubagentResult } from './types'

/** How long a commit or pull request waits for a before-ship agent's report, or for the person's Run or Skip. */
export const BEFORE_SHIP_WAIT_MS = 10 * 60_000
/** Changed files named in an after-changes brief; the agent reads the rest from the checkout. */
const FILES_NAMED = 40
/** Turns remembered as already handled, so a repeat capture never starts an agent twice. */
const TURNS_KEPT = 500

/** What a thread is about to do when its before-ship agents run. */
export type ShipAction = 'ship' | 'commit' | 'pull-request'

/** What CustomAgentRuns needs from the rest of the host. */
export interface CustomAgentRunsHost {
  agents(): readonly CustomAgent[]
  preferences(): AppPreferences | undefined
  get(id: string): AgentSessionInfo
  /** The thread's top-level sessions, oldest first. */
  list(taskId: string): AgentSessionInfo[]
  events(id: string): AgentEvent[]
  spawnSubagent(parentId: string, input: SubagentInput, signal?: AbortSignal): Promise<SubagentResult>
  askCustomAgentRun(id: string, runId: string, header: string, question: string): string
  questionStatus(
    id: string,
    requestId: string,
  ): { outcome?: string; answers: Record<string, string>; request: { questions: AgentQuestion[] } }
  closeQuestion(id: string, requestId: string, outcome: 'obsolete', reason: string): void
  /** The newest finished capture of the thread's turns: its id, the files it changed and the event it ends at. */
  lastTurn(sessionId: string): { id: string; paths: string[]; endSeq: number } | null
  /** Hands a report to the thread's agent the way a helper's report arrives. */
  report(sessionId: string, text: string): Promise<void>
}

interface Pending {
  sessionId: string
  agent: CustomAgent
  trigger: CustomAgentTrigger
  prompt: string
  /** A before-ship run waits on the answer; an after-changes one starts when it comes. */
  answered?: (run: boolean) => void
}

/**
 * Starts the custom agents a person set to run after changes or before shipping, as helpers of the thread: on their own,
 * after a Run on a card, or never, as Settings says. The lead's own choices (`decide`) are not started here.
 */
export class CustomAgentRuns {
  constructor(private readonly host: CustomAgentRunsHost) {}

  /** Cards waiting for Run or Skip, by request id. */
  private readonly pending = new Map<string, Pending>()
  /** After-changes runs already handled, by turn capture and agent. */
  private readonly handled = new Set<string>()
  /** Before-ship reports per thread, kept until the person sends another message. */
  private readonly shipped = new Map<string, { turn: number; reports: Map<string, Promise<string>> }>()

  private mode(): 'auto' | 'ask' | 'off' {
    return this.host.preferences()?.subagents.customAgentRuns ?? 'auto'
  }

  private say(text: string, values: Record<string, string> = {}): string {
    return translate(this.host.preferences()?.language === 'id' ? 'id' : 'en', text, values)
  }

  /** Under Automatically, an agent set to run on another provider still asks when the person wants to be asked. */
  private otherProvider(session: AgentSessionInfo, agent: CustomAgent): boolean {
    return (
      !!this.host.preferences()?.abilities.askBeforeOtherProvider &&
      !!agent.model &&
      agent.model.provider !== session.provider
    )
  }

  private question(session: AgentSessionInfo, agent: CustomAgent, trigger: CustomAgentTrigger): string {
    const name = customAgentHandle(agent.name)
    const ask =
      trigger === 'after-changes'
        ? this.say('Run {0} on the last turn’s changes?', { 0: name })
        : this.say('Run {0} before this commit or pull request?', { 0: name })
    const where =
      agent.model && agent.model.provider !== session.provider
        ? ` ${this.say('It runs on {0}, another provider.', { 0: providerName(agent.model.provider) })}`
        : ''
    return `${ask} ${agent.description}${where}`
  }

  private start(
    sessionId: string,
    agent: CustomAgent,
    trigger: CustomAgentTrigger,
    prompt: string,
    signal?: AbortSignal,
  ): Promise<SubagentResult> {
    return this.host.spawnSubagent(
      sessionId,
      {
        description: trigger === 'after-changes' ? 'After changes' : 'Before commit or pull request',
        prompt,
        type: customAgentHandle(agent.name),
        background: trigger === 'after-changes',
        startedBy: trigger,
      },
      signal,
    )
  }

  /**
   * A top-level turn's changes were captured. Each after-changes agent starts once for a turn that ended well and
   * changed files, never for a turn that only took in a helper's report, so a helper's own work does not start it again.
   */
  afterTurn(sessionId: string): void {
    const mode = this.mode()
    if (mode === 'off') return
    const agents = this.host.agents().filter((agent) => runWhenOf(agent) === 'after-changes')
    if (!agents.length) return
    let session: AgentSessionInfo
    try {
      session = this.host.get(sessionId)
    } catch {
      return
    }
    if (session.parentId) return
    const turn = this.host.lastTurn(sessionId)
    if (!turn?.paths.length) return
    if (!endedWell(this.host.events(sessionId).slice(0, turn.endSeq))) return
    const prompt = afterChangesBrief(turn.paths)
    for (const agent of agents) {
      const key = `${turn.id}:${agent.id}`
      if (this.handled.has(key)) continue
      this.handled.add(key)
      if (this.handled.size > TURNS_KEPT) this.handled.delete(this.handled.values().next().value!)
      if (mode === 'ask' || this.otherProvider(session, agent)) {
        this.ask(session, agent, 'after-changes', prompt)
        continue
      }
      // Best effort: a thread at its helper limit or stopped meanwhile just goes without this run.
      void this.start(sessionId, agent, 'after-changes', prompt).catch(() => {})
    }
  }

  private ask(session: AgentSessionInfo, agent: CustomAgent, trigger: CustomAgentTrigger, prompt: string): string {
    const requestId = this.host.askCustomAgentRun(
      session.id,
      randomUUID(),
      customAgentHandle(agent.name),
      this.question(session, agent, trigger),
    )
    this.pending.set(requestId, { sessionId: session.id, agent, trigger, prompt })
    return requestId
  }

  /** Every recorded event; a resolved Run / Skip card starts its agent or drops it. */
  observe(sessionId: string, event: AgentEvent): void {
    if (event.kind !== 'request-resolved') return
    const pending = this.pending.get(event.requestId)
    if (!pending || pending.sessionId !== sessionId) return
    this.pending.delete(event.requestId)
    const run = event.outcome === 'answered' && this.saidRun(sessionId, event.requestId)
    if (pending.answered) return pending.answered(run)
    if (run) void this.start(sessionId, pending.agent, pending.trigger, pending.prompt).catch(() => {})
  }

  private saidRun(sessionId: string, requestId: string): boolean {
    try {
      const status = this.host.questionStatus(sessionId, requestId)
      const yes = status.request.questions[0]?.options[0]?.label.trim().toLowerCase()
      const answer = Object.values(status.answers)[0]?.trim().toLowerCase()
      return !!yes && answer === yes
    } catch {
      return false
    }
  }

  /**
   * Runs the thread's before-ship agents and returns their reports, for what is about to commit or open a pull request.
   * Nothing is blocked: a report only informs, and a run that outlasts {@link BEFORE_SHIP_WAIT_MS} is stopped. Reports
   * are reused until the person sends another message, so a commit and a pull request right after it run them once.
   */
  async beforeShip(sessionId: string, action: ShipAction, signal?: AbortSignal): Promise<string> {
    const mode = this.mode()
    if (mode === 'off') return ''
    const agents = this.host.agents().filter((agent) => runWhenOf(agent) === 'before-ship')
    if (!agents.length) return ''
    const session = this.host.get(sessionId)
    if (session.parentId) return ''
    const turn = personTurn(this.host.events(sessionId))
    let entry = this.shipped.get(sessionId)
    if (entry?.turn !== turn) {
      entry = { turn, reports: new Map() }
      this.shipped.set(sessionId, entry)
    }
    const reports = entry.reports
    const prompt = beforeShipBrief(action)
    const texts = await Promise.all(
      agents.map((agent) => {
        let report = reports.get(agent.id)
        if (!report) {
          // A run that never reported (refused, cancelled, cut off) runs again next time.
          report = this.shipReport(session, agent, mode, prompt, signal).then(({ text, kept }) => {
            if (!kept) reports.delete(agent.id)
            return text
          })
          reports.set(agent.id, report)
        }
        return report
      }),
    )
    return texts.filter(Boolean).join('\n\n')
  }

  /** The person's commit or pull request from the app: the reports go to the thread's agent as a helper's would. */
  async beforeShipInTask(taskId: string, action: ShipAction): Promise<void> {
    try {
      // A project or worktree view has no thread, and nothing to check for one.
      const session = this.host.list(taskId).findLast((entry) => !entry.parentId)
      // A helper needs a live thread; a stopped or restored one would only be woken to hear that none could run.
      if (!session || !['idle', 'running', 'starting', 'needs-input'].includes(session.state)) return
      const text = await this.beforeShip(session.id, action)
      if (text) await this.host.report(session.id, text)
    } catch {
      // The commit or pull request goes ahead whatever happened to the review.
    }
  }

  private async shipReport(
    session: AgentSessionInfo,
    agent: CustomAgent,
    mode: 'auto' | 'ask',
    prompt: string,
    signal?: AbortSignal,
  ): Promise<{ text: string; kept: boolean }> {
    const name = customAgentHandle(agent.name)
    const stop = new AbortController()
    const abort = () => stop.abort()
    signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, BEFORE_SHIP_WAIT_MS)
    try {
      if (mode === 'ask' || this.otherProvider(session, agent)) {
        const requestId = this.ask(session, agent, 'before-ship', prompt)
        const run = await new Promise<boolean>((resolve) => {
          const pending = this.pending.get(requestId)
          if (pending) pending.answered = resolve
          stop.signal.addEventListener('abort', () => resolve(false), { once: true })
        })
        if (!run) {
          if (this.pending.delete(requestId))
            try {
              this.host.closeQuestion(session.id, requestId, 'obsolete', 'It went ahead without this check.')
            } catch {
              // Already answered or closed.
            }
          // Skip holds for this message; going ahead unanswered asks again next time.
          return { text: '', kept: !stop.signal.aborted }
        }
      }
      if (stop.signal.aborted) return { text: '', kept: false }
      const result = await this.host.spawnSubagent(
        session.id,
        {
          description: 'Before commit or pull request',
          prompt,
          type: name,
          startedBy: 'before-ship',
        },
        stop.signal,
      )
      if (stop.signal.aborted)
        return {
          text: signal?.aborted
            ? ''
            : `[Before-ship check "${name}" stopped after ${BEFORE_SHIP_WAIT_MS / 60_000} minutes without a report]`,
          kept: false,
        }
      return { text: `[Before-ship check "${name}" ${result.status}]\n${result.report}`, kept: true }
    } catch (error) {
      return {
        text: `[Before-ship check "${name}" could not run: ${error instanceof Error ? error.message : String(error)}]`,
        kept: false,
      }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
    }
  }
}

/** The turn in `events` ended without an error, and was not one that only took in helpers' reports. */
function endedWell(events: AgentEvent[]): boolean {
  const start = events.findLastIndex((event) => event.kind === 'user' && !event.agentId && !event.steered)
  const opener = events[start]
  if (!opener || opener.kind !== 'user' || parseTaskReport(opener.text)) return false
  const result = events.findLast((event, index) => index > start && event.kind === 'result' && !event.agentId)
  return result?.kind === 'result' && !result.isError
}

/** Where the person's latest message is; a helper's report coming in does not count as a new one. */
function personTurn(events: AgentEvent[]): number {
  return events.findLastIndex(
    (event) => event.kind === 'user' && !event.agentId && !event.steered && !parseTaskReport(event.text),
  )
}

function afterChangesBrief(paths: string[]): string {
  const named = paths.slice(0, FILES_NAMED).join('\n')
  const more = paths.length > FILES_NAMED ? `\n…and ${paths.length - FILES_NAMED} more` : ''
  return `Ramu started you because the thread's latest turn changed files. Do your job on those changes, as your instructions say. Read them in the checkout (git diff shows what is not committed yet). The thread's agent reads your report.\nChanged files:\n${named}${more}`
}

function beforeShipBrief(action: ShipAction): string {
  const what =
    action === 'commit'
      ? 'commit its changes'
      : action === 'pull-request'
        ? 'open a pull request'
        : 'ship its change (commit, push and open a pull request)'
  return `Ramu started you because the thread is about to ${what}. Check the change it ships, as your instructions say: what is not committed yet (git status, git diff) and the branch's commits that are not on its base branch. Report what should change first, most important first. It goes ahead after your report and does not wait for fixes.`
}
