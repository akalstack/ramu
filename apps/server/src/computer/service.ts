import type { ComputerBackend, ComputerGrant } from '@ramu/shared/computerBridge'
import type { ThreadHold } from '@ramu/shared/types'
import type { AgentPointer } from '@ramu/shared/agentPointer'
import type { AgentDoing } from '@ramu/shared/control/doing'
import { EvidenceFiles } from './evidence'
import { ComputerSession } from './session'
import { TargetClaims } from './claims'

/**
 * Generations each session may use. Every session starts past the one before it, so input meant for one screen, however
 * late it arrives, is never at another's generation.
 */
const SESSION_GENERATIONS = 1_000_000
/** Where the test devices' service starts, between the computers' sessions, so the two never meet either. */
export const TEST_DEVICE_GENERATIONS = SESSION_GENERATIONS / 2

/** Sessions keyed by thread. A grant is bound to one target; a different target needs a new matching grant. */
export class ComputerService {
  private sessions = new Map<string, ComputerSession>()
  private accessRuns = new Map<string, Set<string>>()
  rememberAccessRun(threadId: string, runId: string) {
    const runs = this.accessRuns.get(threadId) ?? new Set<string>()
    runs.add(runId)
    this.accessRuns.set(threadId, runs)
  }
  private accessRequests = new Map<string, 'pending' | 'denied'>()
  accessRequest(runId: string) {
    return this.accessRequests.get(runId)
  }
  beginAccessRequest(runId: string) {
    this.accessRequests.set(runId, 'pending')
  }
  finishAccessRequest(runId: string, denied: boolean) {
    if (denied) this.accessRequests.set(runId, 'denied')
    else this.accessRequests.delete(runId)
  }
  constructor(
    readonly backend: ComputerBackend,
    private readonly now: () => number = Date.now,
    private nextGeneration = 0,
  ) {
    this.claims = new TargetClaims(now, () => this.waitingChanged())
  }
  /** Told when a thread joins, leaves or moves up a line for its target, so its card can show its place. */
  waitingChanged: () => void = () => {}
  /** Whether the app on this computer is open, where the person at it takes and gives back control. */
  localViewer: () => boolean = () => true
  /** Told where a thread's agent acts on its screen and what it does, and null once that goes away. */
  pointerChanged: (threadId: string, pointer: AgentPointer | null, doing: AgentDoing | null) => void = () => {}

  /** Threads waiting in line for their display or app, each with its place; the thread using it is number 1. */
  holds(): Map<string, ThreadHold> {
    const threads = new Map<object, [string, ComputerSession]>(
      [...this.sessions].map(([threadId, session]) => [session, [threadId, session]]),
    )
    const holds = new Map<string, ThreadHold>()
    for (const { owner, position } of this.claims.waiting()) {
      const found = threads.get(owner)
      if (!found) continue
      const [threadId, session] = found
      holds.set(
        threadId,
        session.target.kind === 'app'
          ? { kind: 'app', app: session.target.name, position }
          : { kind: 'screen', position },
      )
    }
    return holds
  }
  /** One claim per display or app across every thread's session. */
  private readonly claims: TargetClaims

  /** Screenshots handed to providers that do not show MCP images; removed with the run or the grant. */
  readonly evidence = new EvidenceFiles()

  status() {
    return this.backend.status()
  }

  /** Called after explicit approval or the enabled host’s Full access policy. Replaces and revokes any earlier grant. */
  grant(
    threadId: string,
    grant: ComputerGrant,
    runtime?: { id: string; name: string; backend: ComputerBackend },
  ): ComputerSession {
    this.sessions.get(threadId)?.revoke()
    void this.evidence.clear(threadId)
    const generation = this.nextGeneration
    this.nextGeneration += SESSION_GENERATIONS
    const session = runtime
      ? new ComputerSession(
          grant,
          runtime.backend,
          this.now,
          { id: runtime.id, name: runtime.name },
          this.claims,
          generation,
        )
      : new ComputerSession(grant, this.backend, this.now, undefined, this.claims, generation)
    session.pointerChanged = (pointer, doing) => this.pointerChanged(threadId, pointer, doing)
    session.localViewer = () => this.localViewer()
    this.sessions.set(threadId, session)
    return session
  }

  /** Thread metadata only; grants and evidence remain private to the service. */
  sessionThreads(): string[] {
    return [...this.sessions.keys()]
  }

  session(threadId: string): ComputerSession | undefined {
    return this.sessions.get(threadId)
  }

  revoke(threadId: string) {
    for (const run of this.accessRuns.get(threadId) ?? []) this.accessRequests.set(run, 'denied')
    this.accessRuns.delete(threadId)
    this.sessions.get(threadId)?.revoke()
    this.sessions.delete(threadId)
    void this.evidence.clear(threadId)
  }

  /**
   * The thread's screen is gone (its test device was given back), so its session ends with it. Unlike `revoke`, nobody
   * refused anything: the agent may open another.
   */
  end(threadId: string) {
    this.sessions.get(threadId)?.revoke()
    this.sessions.delete(threadId)
    void this.evidence.clear(threadId)
  }

  /** The run waits for the person: its screen is free for them, and it carries on if they leave it alone. */
  rest(threadId: string, runId: string) {
    this.sessions.get(threadId)?.rest(runId)
  }

  /** The run exited or Stop was pressed: revoke its lease and queued actions; the grant stays for the next run. */
  endRun(threadId: string, runId: string) {
    this.accessRequests.delete(runId)
    this.accessRuns.get(threadId)?.delete(runId)
    this.sessions.get(threadId)?.stop(runId)
    void this.evidence.clear(threadId)
  }
}
