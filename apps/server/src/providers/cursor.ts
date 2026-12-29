import type { TurnTokens } from '@ramu/shared/types'
import { streamShare } from '../agent/streamShare'
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { modelLegacyMetadata } from './modelLifecycle'
import { modelContextWindow } from './modelContext'
// Grok Build chats through its TypeScript SDK, published as `@cursor/sdk`, running the agent loop locally in this process.
// The SDK has no approval callback: full access runs unsandboxed, other access levels run in Cursor's sandbox.
import { cursorMcpServers, sessionMcpServers, configuredMcpStatus } from './discoveredMcp'
import type {
  AgentOptions,
  InteractionUpdate,
  ModelSelection,
  Run,
  RunResult,
  SDKAgent,
  SDKMessage,
  SDKUserMessage,
} from '@cursor/sdk'
import type {
  AgentEvent,
  AgentModel,
  AgentScope,
  AgentSettings,
  AgentToolKind,
  Attachment,
  McpConnection,
  ReasoningEffort,
} from '@ramu/shared/types'
import {
  ResumeUnavailable,
  TurnEnded,
  type AgentRunner,
  type AgentRunnerFactory,
  type NativeGoalControl,
  type ConnectorCalls,
  type SubagentControl,
} from '../agent/agentRunner'
import { GoalReports } from '../agent/nativeGoals'
import { attachmentPrompt } from '../attachments'
import { providerEnvironment } from './providerBinaries'
import { storedCursorKey } from './cursorAuth'
import { classifyLimit, limitSignal } from './limitClassifier'
import { limitedReading } from './usageLimit'

type Sdk = Pick<typeof import('@cursor/sdk'), 'Agent' | 'Cursor' | 'FileCredentialStore'>
type Wire = Record<string, any>

/** Loaded on first use: the SDK is large and only Cursor chats need it. */
export const loadCursorSdk = (): Promise<Sdk> => import('@cursor/sdk')

/** The version of the SDK this Ramu ships, or null when its manifest cannot be read. The package does not export it. */
export function cursorSdkVersion(): string | null {
  try {
    const entry = createRequire(import.meta.url).resolve('@cursor/sdk')
    const manifest = join(dirname(entry), '..', '..', 'package.json')
    return String((JSON.parse(readFileSync(manifest, 'utf8')) as { version: unknown }).version)
  } catch {
    return null
  }
}

/** Whether Grok Build refused a request because of the login's plan. */
export const cursorPlanRefused = (error: unknown) => (error as { code?: unknown } | null)?.code === 'plan_required'

/** Whether Grok Build turned the login away. A run reports it by message alone. */
function signInRejected(error: unknown): boolean {
  const { name, status, message } = (error ?? {}) as { name?: unknown; status?: unknown; message?: unknown }
  return (
    name === 'AuthenticationError' ||
    status === 401 ||
    (typeof message === 'string' && /invalid user api key/i.test(message))
  )
}

const SIGNED_OUT = 'This Grok Build login is signed out or expired. Sign in again in Settings → Providers.'

/** The SDK's error, or one of its causes, says the command sandbox cannot run on this computer. */
function sandboxUnsupported(error: unknown): boolean {
  let current = error
  for (let depth = 0; current && depth < 8; depth++) {
    const { message, cause } = current as { message?: unknown; cause?: unknown }
    if (typeof message === 'string' && message.includes('sandboxing is not supported')) return true
    current = cause
  }
  return false
}

/** The login's plan leaves the chosen model out. Grok Build sends it with a rate limit's code, though no wait helps. */
const modelOutsidePlan = (error: unknown) => {
  const message = (error as { message?: unknown } | null)?.message
  return typeof message === 'string' && /\bmodel unavailable on\b/i.test(message)
}

/** What an SDK failure means for the person and what to do about it; its own message when that is already plain. */
export function cursorErrorText(error: unknown, platform: NodeJS.Platform = process.platform): string {
  if (cursorPlanRefused(error))
    return 'Grok Build does not accept this login’s plan for this. In Settings → Providers, use another login or an API key from another account.'
  if (modelOutsidePlan(error))
    return 'This model is not available on this login’s Grok Build plan. Choose Auto, or use another login.'
  if (signInRejected(error)) return SIGNED_OUT
  if (sandboxUnsupported(error))
    return platform === 'win32'
      ? 'Grok Build has no command sandbox on Windows, and only Full access runs without it. Switch this thread to Full access, or use another provider.'
      : 'Grok Build could not start its command sandbox on this computer. On Ubuntu 23.10 and later, AppArmor blocks it until you allow it: see “Grok Build’s sandbox on Ubuntu” in the Providers guide. Or switch this thread to Full access, which runs without it.'
  return error instanceof Error ? error.message : String((error as { message?: unknown } | null)?.message ?? error)
}

/**
 * The API key for an account: one set in its environment, else the login saved in its own folder. The default account
 * returns none and lets the SDK use its stored login (`Cursor.auth.login`). A login added in Ramu whose key is missing
 * or expired is refused: the SDK would otherwise fall back to the default login and run (and bill) the wrong account.
 */
export const cursorApiKey = (accountId?: string): string | undefined => {
  const env = providerEnvironment('cursor', undefined, accountId ?? 'default')
  const key = env.CURSOR_API_KEY || (env.RAMU_CURSOR_SDK_DIR ? storedCursorKey(env) : undefined) || undefined
  if (!key && env.RAMU_CURSOR_SDK_DIR) throw new Error(SIGNED_OUT)
  return key
}

/** The same error when it already reads plainly, so its type and code still say what it is. */
const plainError = (error: unknown): unknown => {
  const text = cursorErrorText(error)
  return error instanceof Error && error.message === text ? error : new Error(text, { cause: error })
}

/** Cursor's own codes for a usage or rate limit, which carry no status: `PRO_USER_USAGE_LIMIT`, `RATE_LIMITED`, … */
const USAGE_LIMIT_CODE =
  /^(?:resource_exhausted|rate_limited(?:_changeable)?|\w*_usage_limit|\w*_rate_limit(?:_exceeded)?)$/i

/** Whether an SDK error is a usage or rate limit by its type, status or code, whatever its message says. */
export function cursorUsageLimit(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || modelOutsidePlan(error)) return false
  const { name, status, code } = error as { name?: unknown; status?: unknown; code?: unknown }
  return name === 'RateLimitError' || status === 429 || (typeof code === 'string' && USAGE_LIMIT_CODE.test(code))
}

/** When a limit lifts, from what the SDK read of the server's own headers; undefined leaves it to the message. */
function cursorResetsAt(error: unknown, now = Date.now()): number | undefined {
  const { rateLimit, retryAfterMs } = (error ?? {}) as { rateLimit?: { reset?: unknown }; retryAfterMs?: unknown }
  // The window's reset is in seconds since the epoch.
  const reset = typeof rateLimit?.reset === 'number' ? rateLimit.reset * 1000 : NaN
  if (reset > now) return reset
  return typeof retryAfterMs === 'number' && retryAfterMs > 0 ? now + retryAfterMs : undefined
}

/** The agent is gone from Cursor's store, so resuming cannot work and the thread starts a new one. */
const agentMissing = (error: unknown) =>
  (error as { name?: unknown })?.name === 'AgentNotFoundError' ||
  (error as { code?: unknown })?.code === 'agent_not_found'

/** A run from an earlier process (a crash or restart) still holds the agent. */
const runConflict = (error: unknown) =>
  (error as { name?: unknown })?.name === 'AgentBusyError' ||
  (error instanceof Error && /already has active run/i.test(error.message))

/**
 * How many times Grok Build may go over a finished answer. When its stream drops before the turn ends, the SDK resumes
 * from the last checkpoint and the agent answers again, without a limit of its own. One more pass may still end the turn.
 */
const MAX_ANSWER_PASSES = 2

/** How long Stop waits for Cursor to end the turn before letting go of it. */
const INTERRUPT_WAIT_MS = 10_000

/** Updates that show the agent went on to something new. Stop hooks and sub-agents continue a run only after its turn ends. */
const NEW_WORK: ReadonlySet<InteractionUpdate['type']> = new Set([
  'turn-ended',
  'user-message-appended',
  'partial-tool-call',
  'tool-call-started',
  'tool-call-delta',
  'tool-call-completed',
  'summary-started',
  'summary-completed',
])

const EFFORTS: readonly ReasoningEffort[] = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']
const isEffort = (value: string): value is ReasoningEffort => (EFFORTS as readonly string[]).includes(value)

/** Which of a model's parameters carry effort and Fast, as its catalog names them, kept for building selections. */
const modelParameters = new Map<string, { effort?: string; fast: boolean }>()

/**
 * A Cursor turn's tokens, from the SDK's per-turn `usage` message or the run's result, as Ramu records Claude and Codex
 * turns: cached reads count as input and reasoning as output. A turn without usable counts records none.
 */
export function cursorTurnTokens(usage: unknown): TurnTokens | null {
  if (!usage || typeof usage !== 'object') return null
  const u = usage as {
    inputTokens?: unknown
    outputTokens?: unknown
    cacheReadTokens?: unknown
    cacheWriteTokens?: unknown
    reasoningTokens?: unknown
  }
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
  const input = count(u.inputTokens),
    output = count(u.outputTokens)
  if (input === null || output === null) return null
  const cacheRead = count(u.cacheReadTokens) ?? 0
  const cacheWrite = count(u.cacheWriteTokens) ?? 0
  return {
    input: input + cacheRead + cacheWrite,
    output: output + (count(u.reasoningTokens) ?? 0),
    cacheRead,
    cacheWrite,
  }
}

/**
 * Ramu's model and its effort and Fast choice as the SDK's selection. Cursor's router needs `optimize_for`, so "auto"
 * asks for a balanced pick. Effort and Fast go only to a model whose catalog offers them.
 */
export function cursorModel(id: string | undefined, effort?: ReasoningEffort | null, fast = false): ModelSelection {
  if (!id || id === 'auto' || id === 'auto-smart')
    return { id: 'auto-smart', params: [{ id: 'optimize_for', value: 'balanced' }] }
  const known = modelParameters.get(id)
  const params = [
    ...(effort && known?.effort ? [{ id: known.effort, value: effort }] : []),
    ...(fast && known?.fast ? [{ id: 'fast', value: 'true' }] : []),
  ]
  return params.length ? { id, params } : { id }
}

/** Cursor's own router, and the name it goes by for a login whose plan has only that model. */
const AUTO = 'auto-smart'
const PLAIN_AUTO: ModelSelection = { id: 'default' }

/**
 * The account's model catalog from Cursor's API, with each model's effort levels and whether it has Fast. A plan the API
 * does not answer still runs Auto, so that is what it lists.
 */
export async function cursorModels(accountId?: string, sdk?: Sdk): Promise<AgentModel[]> {
  const { Cursor } = sdk ?? (await loadCursorSdk())
  const apiKey = cursorApiKey(accountId)
  const models = await Cursor.models.list(apiKey ? { apiKey } : {}).catch((error: unknown) => {
    if (cursorPlanRefused(error)) return null
    if (signInRejected(error) || !(apiKey ?? storedCursorKey(process.env)))
      throw new Error('Sign in to Grok Build to see its models.')
    throw plainError(error)
  })
  if (!models)
    return [{ provider: 'cursor', id: AUTO, name: 'Auto', efforts: [], defaultEffort: null, isDefault: true }]
  return models.map((m, index) => {
    const effortParameter = m.parameters?.find((p) => p.id === 'effort' || p.id === 'reasoning')
    const efforts = (effortParameter?.values ?? []).map((v) => v.value.trim().toLowerCase()).filter(isEffort)
    const preset = m.variants
      ?.find((variant) => variant.isDefault)
      ?.params.find((p) => p.id === effortParameter?.id)
      ?.value.toLowerCase()
    const fast = m.parameters?.some((p) => p.id === 'fast') ?? false
    modelParameters.set(m.id, { ...(efforts.length ? { effort: effortParameter!.id } : {}), fast })
    return {
      provider: 'cursor',
      id: m.id,
      name: m.displayName || m.id,
      ...modelLegacyMetadata(m),
      ...(modelContextWindow(m) ? { contextWindow: modelContextWindow(m) } : {}),
      efforts,
      defaultEffort: preset && isEffort(preset) && efforts.includes(preset) ? preset : null,
      ...(fast ? { serviceTiers: ['standard', 'fast'] } : {}),
      isDefault: m.id === 'auto-smart' || (index === 0 && !models.some((x) => x.id === 'auto-smart')),
    }
  })
}

const KINDS: Record<string, AgentToolKind> = {
  shell: 'execute',
  read: 'read',
  edit: 'edit',
  write: 'edit',
  delete: 'delete',
  grep: 'search',
  glob: 'search',
  ls: 'search',
  semSearch: 'search',
  webFetch: 'fetch',
  webSearch: 'fetch',
}
const summaryOf = (args: unknown): string => {
  const a = (args && typeof args === 'object' ? args : {}) as Wire
  return String(a.command ?? a.path ?? a.filePath ?? a.pattern ?? a.query ?? a.url ?? a.description ?? '')
}
const json = (value: unknown, max: number): string => {
  try {
    return (typeof value === 'string' ? value : JSON.stringify(value, null, 2)).slice(-max)
  } catch {
    return ''
  }
}

/** The turn's message: images go to the model as images, other files as text and paths (`attachmentPrompt`). */
export async function cursorMessage(prompt: string, attachments: Attachment[] = []): Promise<string | SDKUserMessage> {
  const images = await Promise.all(
    attachments
      .filter((file) => file.mimeType.startsWith('image/'))
      .map(async (file) => ({ data: (await readFile(file.path)).toString('base64'), mimeType: file.mimeType })),
  )
  const text = await attachmentPrompt(prompt, attachments)
  return images.length ? { text, images } : text
}

export const createCursorRunner: AgentRunnerFactory = (scope, settings, emit, readOnly) =>
  new CursorSession(scope, settings, emit, readOnly)

export class CursorSession implements AgentRunner {
  readonly canSteer = true
  /** `run.steer` adds to the running turn; when it cannot, the message waits for the turn to end. */
  readonly steerInterrupts = false
  private connection?: McpConnection
  private agent?: SDKAgent
  private run?: Run
  private active?: Promise<void>
  /** A turn on its way to a run, which Stop can end before there is one to cancel. */
  private starting?: { turn: Promise<void>; abort: AbortController }
  private stopped = false
  private cancelled = false
  /** Whether the current step wrote text, and how many steps in a row did nothing but go over the answer. */
  private stepAnswered = false
  private answerPasses = 0
  /** The run was ended for repeating an answer it had finished, so the turn is done rather than stopped. */
  private repeated = false
  private text = new Map<string, string>()
  private segment = 0
  private lastKind: 'text' | 'thinking' | 'tool' | undefined
  private tools = 0
  private tokens: TurnTokens | null = null
  private readonly goalReports = new GoalReports()
  /** The objective of a run Cursor's own `/goal` loop drives; it reports nothing else, so the run's end is the verdict. */
  private goalRun?: string
  /**
   * Cursor's own `/goal`, sent as a slash command. The SDK reports no goal state, so a run that ends without failing
   * or being cancelled counts as met.
   */
  readonly goal: NativeGoalControl = {
    set: async ({ objective, active }) => {
      if (!active) return
      this.goalRun = objective
      this.goalReports.send({ objective, status: 'active' })
      await this.send(`/goal ${objective.replace(/\s+/g, ' ').trim()}`)
    },
    clear: async () => {
      if (!this.goalRun) return
      this.goalRun = undefined
      this.goalReports.send(null)
      if (this.active || this.starting) await this.interrupt()
    },
    onReport: (listener) => this.goalReports.add(listener),
  }

  constructor(
    private scope: AgentScope,
    private settings: AgentSettings,
    private emit: (event: AgentEvent, limit?: boolean | 'low') => void,
    private readOnly = false,
    private sdk?: Sdk,
  ) {}

  setTools(connection: McpConnection): void {
    this.connection = connection
  }

  async mcpStatus() {
    return configuredMcpStatus(this.scope, this.connection)
  }

  /** Not persisted by the SDK, so they go with every create, resume and send. */
  private mcpServers(): AgentOptions['mcpServers'] {
    return this.connection
      ? {
          ...(cursorMcpServers(
            sessionMcpServers(
              this.scope,
              this.connection,
              'cursor',
              this.settings.accountId,
              this.connection?.sharingProjectId,
            ),
          ) as NonNullable<AgentOptions['mcpServers']>),
          ramu: {
            type: 'http',
            url: this.connection.url,
            headers: { Authorization: `Bearer ${this.connection.token}` },
          },
        }
      : undefined
  }

  /** Auto-review judges each MCP call in Auto and refuses what it does not allow; Grok Build asks nobody itself. */
  setConnectorCalls(calls: ConnectorCalls): void {
    calls.setReviewed(this.settings.access === 'auto' && !this.readOnly)
  }

  private subagents?: SubagentControl
  setSubagents(control: SubagentControl): void {
    this.subagents = control
  }

  private options(): AgentOptions {
    const apiKey = cursorApiKey(this.settings.accountId)
    return {
      ...(apiKey ? { apiKey } : {}),
      model: cursorModel(this.settings.model, this.settings.effort, this.settings.serviceTier === 'fast'),
      local: {
        cwd: this.scope.cwd,
        autoReview: this.settings.access === 'auto' && !this.readOnly,
        ...(this.scope.additionalDirs.length ? { dirs: this.scope.additionalDirs } : {}),
        // Team rules, managed policy and plugins apply as in Cursor itself.
        settingSources: ['project', 'user', 'team', 'mdm', 'plugins'],
        // Without approvals, only full access may write outside the workspace or use the network.
        ...(this.settings.access !== 'full' || this.readOnly ? { sandboxOptions: { enabled: true } } : {}),
      },
      ...(this.mcpServers() ? { mcpServers: this.mcpServers() } : {}),
      // Not persisted by the SDK either. Cursor asks nobody before a subagent starts, so it has them or it does not.
      ...(this.subagents?.offered === false ? { disallowedTools: ['task' as const] } : {}),
      ...(this.readOnly ? { tools: ['read', 'grep', 'glob', 'ls', 'semSearch'], mode: 'plan' as const } : {}),
    }
  }

  start(prompt: string, resume: string | null, attachments?: Attachment[]): Promise<void> {
    return this.begin((signal) => this.open(prompt, resume, attachments, signal))
  }

  async send(prompt: string, attachments: Attachment[] = []): Promise<void> {
    if (this.active || this.starting) throw new Error('Wait for the current turn to finish, or interrupt it first.')
    if (!this.agent || this.stopped) throw new Error('Grok Build session is not running')
    await this.begin((signal) => this.launch(prompt, attachments, signal))
  }

  private async begin(work: (signal: AbortSignal) => Promise<void>): Promise<void> {
    const abort = new AbortController()
    this.cancelled = false
    const starting = { turn: work(abort.signal), abort }
    this.starting = starting
    try {
      await starting.turn
    } finally {
      if (this.starting === starting) this.starting = undefined
    }
  }

  private async open(
    prompt: string,
    resume: string | null,
    attachments: Attachment[] | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    const { Agent } = this.sdk ?? (await loadCursorSdk())
    /** A login with only the plain Auto model refuses the router by name; ask again for the one it has. */
    const withAuto = (run: (options: AgentOptions) => Promise<SDKAgent>): Promise<SDKAgent> => {
      const options = this.options()
      return run(options).catch((e: unknown) => {
        if (!(e instanceof Error) || !e.message.startsWith(`Cannot use this model: ${AUTO}.`)) throw e
        return run({ ...options, model: PLAIN_AUTO })
      })
    }
    if (resume) {
      try {
        this.agent = await withAuto((options) => Agent.resume(resume, options))
      } catch (e) {
        // Only a missing agent starts over; a network or sign-in failure keeps the thread's Cursor history.
        if (agentMissing(e)) throw new ResumeUnavailable(`Grok Build no longer has this agent: ${(e as Error).message}`)
        throw plainError(e)
      }
    } else
      this.agent = await withAuto((options) => Agent.create(options)).catch((e: unknown) => {
        throw plainError(e)
      })
    // Stopped while the agent was opening: close it, or the commands it starts would outlive the thread.
    if (this.stopped) return this.agent.close()
    this.emit({
      kind: 'init',
      mcpServers: configuredMcpStatus(this.scope, this.connection, true, {
        provider: 'cursor',
        accountId: this.settings.accountId,
      }).servers,
      cwd: this.scope.cwd,
      model: this.settings.model || 'auto',
      providerSessionId: this.agent.agentId,
    })
    await this.launch(prompt, attachments, signal)
  }

  private async launch(prompt: string, attachments: Attachment[] = [], signal: AbortSignal): Promise<void> {
    this.text.clear()
    this.segment = 0
    this.lastKind = undefined
    this.tools = 0
    this.tokens = null
    this.stepAnswered = false
    this.answerPasses = 0
    this.repeated = false
    this.emit({ kind: 'state', state: 'running' })
    const mcpServers = this.mcpServers()
    const message = await cursorMessage(prompt, attachments)
    const start = () =>
      this.agent!.send(message, {
        ...(mcpServers ? { mcpServers } : {}),
        signal,
        onDelta: ({ update }) => this.watchRepeats(update.type),
      })
    let run: Run
    try {
      signal.throwIfAborted()
      run = await start().catch(async (e) => {
        if (!runConflict(e)) throw e
        // A run left by an earlier process still holds the agent: end it, then start this turn.
        const { Agent } = this.sdk ?? (await loadCursorSdk())
        const local = { runtime: 'local' as const, cwd: this.scope.cwd }
        const held = (await Agent.listRuns(this.agent!.agentId, { ...local, limit: 1 })).items.find(
          (candidate) => candidate.status === 'running',
        )
        if (!held) throw e
        await Agent.cancelRun(held.id, local)
        return start()
      })
    } catch (e) {
      // Over before it ran: the listener may send the next message at once.
      this.starting = undefined
      this.finish(undefined, e)
      return
    }
    this.run = run
    this.active = this.consume(run)
  }

  private async consume(run: Run): Promise<void> {
    let error: unknown
    let result: RunResult | undefined
    try {
      const slice = streamShare()
      for await (const message of run.stream()) {
        const turn = slice.share()
        if (turn) await turn
        if (!this.stopped && !this.repeated) this.handle(message)
      }
      result = await run.wait()
    } catch (e) {
      error = e
    }
    this.active = undefined
    this.run = undefined
    this.finish(result, error)
  }

  /** Ends a run that keeps going over an answer it has finished. Tool calls, messages and summaries are new work. */
  private watchRepeats(update: InteractionUpdate['type']): void {
    if (update === 'step-started') {
      this.stepAnswered = false
      if (this.answerPasses < MAX_ANSWER_PASSES || !this.run || this.repeated) return
      this.repeated = true
      void this.run.cancel().catch(() => {})
    } else if (update === 'text-delta') this.stepAnswered = true
    else if (update === 'step-completed') {
      if (this.stepAnswered || this.answerPasses) this.answerPasses++
    } else if (NEW_WORK.has(update)) {
      this.stepAnswered = false
      this.answerPasses = 0
    }
  }

  private finish(result: RunResult | undefined, thrownError?: unknown): void {
    if (this.stopped) return
    // Ending a run, by Stop or for repeating itself, may surface as an error of its own.
    const ended = this.cancelled || this.repeated
    const thrown = thrownError === undefined || ended ? undefined : cursorErrorText(thrownError)
    const reply = [...this.text.entries()]
      .filter(([key]) => key.startsWith('text:'))
      .map(([, text]) => text)
      .join('\n')
      .trim()
    const failed =
      thrown ??
      (result?.status === 'error' && !ended
        ? result.error?.message
          ? cursorErrorText(result.error)
          : 'Grok Build failed'
        : undefined)
    const cancelled = this.cancelled || (result?.status === 'cancelled' && !this.repeated)
    const match = failed
      ? cursorUsageLimit(thrownError) || cursorUsageLimit(result?.error)
        ? ({ confidence: 'high', source: 'structured' } as const)
        : classifyLimit(failed, { provider: 'cursor', channel: 'error' })
      : cancelled
        ? null
        : classifyLimit(reply, { provider: 'cursor', channel: 'reply', toolCalls: this.tools })
    if (match?.confidence === 'high')
      this.emit({
        kind: 'usage',
        readings: [limitedReading(this.settings, failed ?? reply, Date.now(), cursorResetsAt(thrownError))],
      })
    const tokens = this.tokens ?? cursorTurnTokens(result?.usage)
    const goal = this.goalRun
    this.goalRun = undefined
    if (goal) this.goalReports.send({ objective: goal, status: failed || cancelled || match ? 'paused' : 'complete' })
    this.emit(
      {
        kind: 'result',
        isError: !!failed || !!match,
        text: failed ?? (match ? reply : cancelled ? 'cancelled' : 'end_turn'),
        costUsd: null,
        ...(tokens ? { tokens } : {}),
      },
      limitSignal(match),
    )
  }

  /** The stream sends text and reasoning in pieces; a tool call between pieces starts a new message. */
  private grow(kind: 'text' | 'thinking', piece: string): void {
    if (this.lastKind === 'tool' || (this.lastKind && this.lastKind !== kind)) this.segment++
    this.lastKind = kind
    const key = `${kind}:${this.segment}`
    const text = (this.text.get(key) ?? '') + piece
    this.text.set(key, text)
    this.emit({ kind, text, messageId: `${this.run?.id ?? ''}:${key}` })
  }

  private handle(message: SDKMessage): void {
    if (message.type === 'usage') {
      this.tokens = cursorTurnTokens(message.usage) ?? this.tokens
      return
    }
    if (message.type === 'assistant') {
      for (const block of message.message.content)
        if (block.type === 'text' && block.text) this.grow('text', block.text)
    } else if (message.type === 'thinking') {
      if (message.text) this.grow('thinking', message.text)
    } else if (message.type === 'tool_call') {
      this.lastKind = 'tool'
      if (this.special(message)) return
      if (message.status === 'running') {
        this.tools++
        this.emit({
          kind: 'tool-use',
          toolUseId: message.call_id,
          name: message.name,
          summary: summaryOf(message.args) || message.name,
          toolKind: KINDS[message.name] ?? 'other',
          input: json(message.args ?? {}, 256_000),
          status: 'in_progress',
        })
      } else
        this.emit({
          kind: 'tool-result',
          toolUseId: message.call_id,
          isError: message.status === 'error',
          summary: json(message.result ?? '', 64_000),
          status: message.status === 'error' ? 'failed' : 'completed',
        })
    } else if (message.type === 'status' && message.status === 'ERROR' && message.message)
      this.emit({ kind: 'error', message: cursorErrorText(message) })
  }

  /**
   * Cursor's todo list, plans and sub-agents, which have their own cards rather than a generic tool row, as T3 Code
   * shows them. True when the call was one of them.
   */
  private special(message: Extract<SDKMessage, { type: 'tool_call' }>): boolean {
    const args = (message.args ?? {}) as Wire
    const result = (message.result ?? {}) as Wire
    if (message.name === 'updateTodos') {
      if (message.status === 'running') this.tools++
      const todos: Wire[] = Array.isArray(result.value?.todos)
        ? result.value.todos
        : Array.isArray(args.todos)
          ? args.todos
          : []
      const entries = todos
        .filter((todo) => todo?.status !== 'cancelled' && typeof todo?.content === 'string' && todo.content.trim())
        .map((todo) => ({
          content: String(todo.content).trim(),
          status:
            todo.status === 'inProgress'
              ? ('in_progress' as const)
              : todo.status === 'completed'
                ? ('completed' as const)
                : ('pending' as const),
          priority: 'medium' as const,
        }))
      if (entries.length) this.emit({ kind: 'plan', messageId: `${this.agent?.agentId ?? ''}:todos`, entries })
      return true
    }
    if (message.name === 'createPlan') {
      if (message.status === 'running') this.tools++
      if (typeof args.plan === 'string' && args.plan.trim())
        this.emit({ kind: 'text', text: args.plan, messageId: `${this.run?.id ?? ''}:plan:${message.call_id}` })
      return true
    }
    if (message.name === 'task') {
      if (message.status === 'running') this.tools++
      const prompt = typeof args.prompt === 'string' ? args.prompt : ''
      const type = args.subagentType as Wire | undefined
      // The report is the helper's last reply among the steps it took.
      const steps: Wire[] = Array.isArray(result.value?.conversationSteps) ? result.value.conversationSteps : []
      const report = steps
        .map(
          (step) =>
            step?.assistantMessage?.text ?? (step?.type === 'assistantMessage' ? step.message?.text : undefined),
        )
        .filter((text): text is string => typeof text === 'string' && !!text.trim())
        .at(-1)
      this.emit({
        kind: 'agent',
        agentId: message.call_id,
        toolUseId: message.call_id,
        name: String(args.description || prompt.split('\n')[0]!.slice(0, 80) || 'Sub-agent'),
        ...(type && type.kind && type.kind !== 'unspecified' ? { agentType: String(type.name ?? type.kind) } : {}),
        ...(prompt ? { prompt } : {}),
        ...(typeof args.model === 'string' && args.model ? { model: args.model } : {}),
        status: message.status === 'running' ? 'running' : message.status === 'error' ? 'failed' : 'completed',
        ...(report ? { summary: report } : {}),
      })
      return true
    }
    return false
  }

  async steer(prompt: string, attachments: Attachment[] = []): Promise<void> {
    const run = this.run
    if (this.stopped) throw new Error('There is no running turn to steer')
    if (!run) throw new TurnEnded()
    // The agent answers a steer with new steps in the same run.
    this.answerPasses = 0
    // Steering carries text only, so a message with images waits for the turn and goes with them.
    const images = attachments.some((file) => file.mimeType.startsWith('image/'))
    const outcome =
      !images && run.steer && run.supports('stream')
        ? await run.steer(await attachmentPrompt(prompt, attachments))
        : null
    if (outcome === 'complete_delivered') return
    // Not taken into the running turn: it becomes the next one.
    await this.active
    await this.send(prompt, attachments)
  }

  async interrupt(): Promise<void> {
    const starting = this.starting
    if (!this.run && !starting) return
    this.cancelled = true
    if (this.run) await this.run.cancel().catch(() => {})
    else starting!.abort.abort()
    // A turn that does not end after Stop is let go, so the thread is never stuck waiting on it.
    await Promise.race([
      this.active ?? starting?.turn.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, INTERRUPT_WAIT_MS)),
    ])
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.starting?.abort.abort()
    await this.run?.cancel().catch(() => {})
    this.agent?.close()
  }

  replyPermission(): void {
    throw new Error('Grok Build does not ask for approvals.')
  }

  replyQuestion(): void {
    throw new Error('Grok Build does not ask questions through Ramu.')
  }
}
