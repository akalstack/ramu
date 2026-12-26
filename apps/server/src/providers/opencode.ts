import { whenRoom, type CommandGate } from '../agent/commandGate'
import type { TurnTokens } from '@ramu/shared/types'
import { streamShare } from '../agent/streamShare'
import { runnable } from './windowsCommand'
import { openCodeRamuName, ramuTool } from '@ramu/shared/chat/ramuTools'
import { mcpCallSkipsCard, selfGatedRamuTool, type McpCallServer } from '../agent/toolApprovals'
import { couldBeAnother, registeredServer } from '../agent/ownServers'
import { ownedEnvironment, trackProcess } from '../agent/processOwners'
import { exitReason, recordOutput } from './exitReason'
import { addTokens } from './turnTokens'
import { permissionKey } from '../agent/permissionApprovals'
// OpenCode 2 chats through its HTTP API (`@opencode/client`). Each chat runs its own `opencode serve`, so the
// account's config directories and the per-chat config (Ramu's tool server, skills, sub-agent switch) stay separate.
import { TOOL_OUTPUT_CEILING } from '../agent/toolOutputCap'
import { openCodeMcpServers, sessionMcpServers, configuredMcpStatus } from './discoveredMcp'
import { spawn, type ChildProcess } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { createServer } from 'node:net'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import { OpenCode } from '@opencode/client'
import { agentContent } from '@ramu/shared/chat/agentContent'
import type {
  AgentContent,
  AgentEvent,
  AgentQuestion,
  AgentScope,
  AgentSettings,
  AgentToolKind,
  Attachment,
  McpConnection,
} from '@ramu/shared/types'
import {
  ResumeUnavailable,
  TurnEnded,
  type AgentRunner,
  type AgentRunnerFactory,
  type NativeGoalControl,
  type SubagentControl,
} from '../agent/agentRunner'
import { GoalReports, openCodeGoalReport } from '../agent/nativeGoals'
import { providerAdapter } from './adapters'
import { providerBinary, providerEnvironment } from './providerBinaries'
import { classifyLimit, limitSignal } from './limitClassifier'
import { limitedReading } from './usageLimit'

type Wire = Record<string, any>
type Client = ReturnType<typeof OpenCode.make>
type Outcome = { error?: string; interrupted?: boolean }

/**
 * The chat's inline config: the user's own plus Ramu's skills, tool server and tool output cut. OpenCode 2 lists MCP servers under
 * `mcp.servers` and reads this per process, so nothing is written to the user's config or OpenCode's database.
 */
export function openCodeServerEnv(
  connection: McpConnection | undefined,
  existing = process.env.OPENCODE_CONFIG_CONTENT,
  repoServers: Record<string, Wire> = {},
): Record<string, string> {
  let config: Wire = {}
  try {
    config = existing ? JSON.parse(existing) : {}
  } catch {}
  if (!config || typeof config !== 'object' || Array.isArray(config)) config = {}
  // Ramu's managed-skill export joins the `skills` folders: a list, or the older `{ paths, urls }` object.
  const skillPaths = connection?.skillsDir
    ? (providerAdapter('opencode').skillsLaunch?.(connection.skillsDir).configPaths ?? [])
    : []
  if (skillPaths.length) {
    const legacy = config.skills && typeof config.skills === 'object' && !Array.isArray(config.skills)
    const listed: string[] = Array.isArray(config.skills) ? config.skills : legacy ? (config.skills.paths ?? []) : []
    const merged = [...new Set([...listed, ...skillPaths])]
    config.skills = legacy ? { ...config.skills, paths: merged } : merged
  }
  const mcp = config.mcp && typeof config.mcp === 'object' && !Array.isArray(config.mcp) ? config.mcp : {}
  const ramu = {
    type: 'remote',
    headers: { Authorization: `Bearer ${connection?.token}` },
    // Questions and helpers can wait a long time for the user.
    timeout: { execution: 3_600_000 },
  }
  // OpenCode keeps the head of a long tool result and saves the whole of it in its own data folder; Ramu sets that cut to
  // its budget (head only: OpenCode has no tail option) unless the inline config chose one.
  if (connection && config.tool_output === undefined)
    config.tool_output = { max_lines: TOOL_OUTPUT_CEILING.lines, max_bytes: TOOL_OUTPUT_CEILING.bytes }
  if (connection)
    config.mcp = {
      ...mcp,
      servers: {
        ...repoServers,
        ...(mcp.servers && typeof mcp.servers === 'object' ? mcp.servers : {}),
        // The tools an agent must always see are listed directly (codemode off); the rest are reached through execute.
        // Both keep the `ramu` prefix that the transcript and approvals recognise (see openCodeMcpCall).
        ramu: { ...ramu, url: toolSubsetUrl(connection.url, 'always'), codemode: false },
        ramu_tools: { ...ramu, url: toolSubsetUrl(connection.url, 'deferred') },
      },
    }
  return Object.keys(config).length ? { OPENCODE_CONFIG_CONTENT: JSON.stringify(config) } : {}
}

/** OpenCode's permission, and tool, for starting a subagent. */
const SUBAGENT_ACTION = 'subagent'

/**
 * Session rules for the chosen access. Allow edits is an explicit native policy, independent of permissive user
 * defaults. Full access is OpenCode's own `"*": "allow"`: rules are evaluated last match first, and session rules come
 * after the user's config, so it also overrides their ask and deny rules; commands still ask, so Ramu can stop the
 * dangerous few. Auto (and anything else) adds nothing:
 * `permission.asked` approves what is emitted and explicit deny rules never reach it, like `opencode --auto`.
 * A subagent asks in full access too, so Ramu can keep them to one while the host or plan is short; `subagents` false
 * denies them in every mode, which also takes the tool away from the model.
 */
export function openCodePermissions(access?: AgentSettings['access'], subagents = true) {
  const rules: { action: string; resource: string; effect: 'allow' | 'deny' | 'ask' }[] =
    access === 'edits'
      ? [
          { action: '*', resource: '*', effect: 'ask' },
          { action: 'read', resource: '*', effect: 'allow' },
          { action: 'read', resource: '*.env', effect: 'ask' },
          { action: 'read', resource: '*.env.*', effect: 'ask' },
          { action: 'read', resource: '*.env.example', effect: 'allow' },
          ...['glob', 'grep', 'lsp', 'skill', 'todowrite', 'question'].map((action) => ({
            action,
            resource: '*',
            effect: 'allow' as const,
          })),
          { action: 'bash', resource: '*', effect: 'ask' },
          { action: 'edit', resource: '*', effect: 'allow' },
        ]
      : access === 'full'
        ? [
            { action: '*', resource: '*', effect: 'allow' },
            // Every command comes to Ramu, which answers at once except for the few that can destroy work or the machine.
            { action: 'bash', resource: '*', effect: 'ask' },
            { action: SUBAGENT_ACTION, resource: '*', effect: 'ask' },
          ]
        : []
  return subagents ? rules : [...rules, { action: SUBAGENT_ACTION, resource: '*', effect: 'deny' }]
}

/**
 * The MCP tool an OpenCode permission request is for: OpenCode names it `<server>_<tool>`. A `ramu_` name could belong
 * to another server whose name starts with ramu, so it only counts for a tool Ramu knows, and only once no other loaded
 * server fits it (see nameIsOurs).
 */
export function openCodeMcpCall(action: string): { server: McpCallServer; tool: string } {
  const shared = /^shared_mcp_(.+)$/.exec(action)?.[1]
  if (shared) return { server: 'shared_mcp', tool: shared }
  const ramu = openCodeRamuName(action)
  return ramu && (ramuTool({ name: `mcp__ramu__${ramu}`, summary: '' }) || selfGatedRamuTool(ramu))
    ? { server: 'ramu', tool: ramu }
    : { server: 'other', tool: action }
}

/** Ramu's tool endpoint serving only part of its catalog. */
const toolSubsetUrl = (url: string, tools: 'always' | 'deferred') => {
  const parsed = new URL(url)
  parsed.searchParams.set('tools', tools)
  return parsed.toString()
}

/** `provider/model` as Ramu stores it; the model part may itself contain slashes. */
export function openCodeModel(
  id: string | undefined,
  effort?: string | null,
): { providerID: string; id: string; variant?: string } | undefined {
  const at = id?.indexOf('/') ?? -1
  // Ramu's effort levels come from OpenCode's own variants (see the catalog), so they pass through as the variant.
  return id && at > 0
    ? { providerID: id.slice(0, at), id: id.slice(at + 1), ...(effort ? { variant: effort } : {}) }
    : undefined
}

const KINDS: Record<string, AgentToolKind> = {
  shell: 'execute',
  bash: 'execute',
  edit: 'edit',
  write: 'edit',
  patch: 'edit',
  apply_patch: 'edit',
  read: 'read',
  grep: 'search',
  glob: 'search',
  list: 'search',
  ls: 'search',
  webfetch: 'fetch',
  websearch: 'fetch',
}
const toolSummary = (input: Wire | undefined): string =>
  String(input?.command ?? input?.filePath ?? input?.path ?? input?.pattern ?? input?.url ?? input?.description ?? '')
/**
 * Screenshots and other raster images a tool returned inline (OpenCode sends them as `file` parts with a data URL), for
 * the tool's card. Remote or local file URLs and SVG are not shown.
 */
const toolImages = (content: unknown): AgentContent[] =>
  Array.isArray(content)
    ? content.flatMap((part: Wire) => {
        const url = typeof part?.url === 'string' ? part.url : typeof part?.uri === 'string' ? part.uri : ''
        const mime = typeof part?.mime === 'string' ? part.mime : ''
        return part?.type === 'file' &&
          /^image\/(png|jpe?g|gif|webp)$/i.test(mime) &&
          url.startsWith(`data:${mime};base64,`)
          ? agentContent({ type: 'image', uri: url })
          : []
      })
    : []
/** OpenCode reports a shell command that exits non-zero as a successful tool call; its exit code says otherwise. */
const commandFailed = (tool: string | undefined, metadata: Wire | undefined) => {
  const exit = metadata?.exit ?? metadata?.exitCode
  return (tool === 'bash' || tool === 'shell') && typeof exit === 'number' && exit !== 0
}
/** How long OpenCode's event stream may take to connect before the thread says so instead of waiting forever. */
const SUBSCRIBE_TIMEOUT_MS = 10_000
/** How long OpenCode may take to name its MCP servers before a call that looks like Ramu's asks instead. */
const MCP_LIST_TIMEOUT_MS = 5_000
const toolText = (content: unknown): string =>
  Array.isArray(content)
    ? content
        .map((c: Wire) => (typeof c?.text === 'string' ? c.text : ''))
        .join('')
        .slice(-64_000)
    : ''

/** An OpenCode form as Ramu questions, keyed by field. Free-text fields have no options. */
export function formQuestions(form: Wire): AgentQuestion[] {
  return (form.fields ?? [])
    .filter((f: Wire) => !f.hidden && ['string', 'boolean', 'multiselect', 'number', 'integer'].includes(f.type))
    .map((f: Wire) => ({
      id: f.key,
      question: f.description || f.title || form.title || f.key,
      header: (f.title || f.key).slice(0, 40),
      multiSelect: f.type === 'multiselect',
      options:
        f.type === 'boolean'
          ? [
              { label: 'Yes', description: '' },
              { label: 'No', description: '' },
            ]
          : (f.options ?? []).map((o: Wire) => ({
              label: String(o.label ?? o.value),
              description: String(o.description ?? ''),
            })),
    }))
}

/** Ramu's text answers in the types the form's fields take. */
export function formAnswer(
  form: Wire,
  answers: Record<string, string>,
): Record<string, string | number | boolean | string[]> {
  const out: Record<string, string | number | boolean | string[]> = {}
  for (const f of form.fields ?? []) {
    const text = answers[f.key]
    if (text === undefined) continue
    const option = (label: string) =>
      String((f.options ?? []).find((o: Wire) => String(o.label ?? o.value) === label)?.value ?? label)
    out[f.key] =
      f.type === 'boolean'
        ? /^(yes|true)$/i.test(text.trim())
        : f.type === 'number' || f.type === 'integer'
          ? Number(text)
          : f.type === 'multiselect'
            ? text.split(/,\s*/).filter(Boolean).map(option)
            : option(text)
  }
  return out
}

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as { port: number }
      server.close(() => resolve(port))
    })
  })

/** Whether OpenCode's saved folder is `cwd`, links followed. An answer that names no folder has nothing to move. */
const sameFolder = (saved: unknown, cwd: string): boolean => {
  if (typeof saved !== 'string' || saved === cwd) return true
  try {
    return realpathSync(saved) === realpathSync(cwd)
  } catch {
    return false
  }
}

/** Starts `opencode serve` for one chat and waits until it prints its address. */
async function startServer(
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ child: ChildProcess; url: string; password?: string; output: { last(): string } }> {
  const port = await freePort()
  const start = runnable(providerBinary('opencode'), ['serve', '--hostname', '127.0.0.1', '--port', String(port)])
  const child = trackProcess(
    spawn(start.file, start.args, {
      cwd,
      env: ownedEnvironment(env),
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    }),
  )
  const output = recordOutput(child.stderr)
  return new Promise((resolve, reject) => {
    let url = '',
      password: string | undefined
    const lines = createInterface({ input: child.stdout! })
    const done = (error?: Error) => {
      clearTimeout(timer)
      clearTimeout(grace)
      lines.removeAllListeners('line')
      if (error) {
        child.kill()
        reject(error)
      } else resolve({ child, url, output, ...(password ? { password } : {}) })
    }
    const timer = setTimeout(
      () =>
        done(
          new Error(
            `OpenCode did not start its server in time.${output.last() ? ` Last output: ${output.last()}` : ''}`,
          ),
        ),
      30_000,
    )
    let grace: NodeJS.Timeout | undefined
    lines.on('line', (line) => {
      url ||= /listening on (\S+)/i.exec(line)?.[1] ?? ''
      password ??= /password (\S+)/i.exec(line)?.[1]
      // The password, when there is one, follows the address.
      if (url && password) done()
      else if (url && !grace) grace = setTimeout(() => done(), 1000)
    })
    child.once('error', (e) =>
      done(new Error(`Cannot start OpenCode. Install it and configure a model provider first. ${e.message}`)),
    )
    child.once('exit', (code, signal) =>
      done(new Error(`${exitReason('OpenCode', code, signal, output.last())} It stopped before it was ready.`)),
    )
  })
}

export const createOpenCodeRunner: AgentRunnerFactory = (scope, settings, emit, readOnly) =>
  new OpenCodeSession(scope, settings, emit, readOnly)

export class OpenCodeSession implements AgentRunner {
  readonly canSteer = true
  /** OpenCode adds a steering message to the running turn instead of cancelling it. */
  readonly steerInterrupts = false
  private connection?: McpConnection
  private child?: ChildProcess
  private client?: Client
  private sessionId = ''
  private stopped = false
  private events = new AbortController()
  private turn?: { done: (outcome: Outcome) => void; finished: Promise<void> }
  private text = new Map<string, string>()
  private thinking = new Map<string, string>()
  private tools = 0
  private cost = 0
  private tokens: TurnTokens | null = null
  private permissions = new Set<string>()
  private forms = new Map<string, Wire>()
  /** `tool.called` carries the input but not the tool's name. */
  private toolNames = new Map<string, string>()
  private readonly goalReports = new GoalReports()
  /**
   * OpenCode's own goal loop: its `/goal` command, read back through the `opencode.goal` plugin's `get` and `changed`.
   * It has no paused state of its own to set, so a paused set leaves it alone until Ramu sets the goal active.
   */
  readonly goal: NativeGoalControl = {
    set: async ({ objective, active }) => {
      // OpenCode before 2.2.5 has no goal plugin: the read fails and Ramu's own loop carries the goal instead.
      await this.readGoal()
      if (active) await this.command('goal', objective.replace(/\s+/g, ' ').trim())
    },
    clear: async () => {
      if (!this.client || this.stopped) return
      const current = await this.readGoal().catch(() => null)
      if (current) await this.command('goal', 'clear').catch(() => {})
    },
    onReport: (listener) => this.goalReports.add(listener),
  }

  constructor(
    private scope: AgentScope,
    private settings: AgentSettings,
    private emit: (event: AgentEvent, limit?: boolean | 'low') => void,
    private readOnly = false,
    /** Tests pass a client for an already running server. */
    private connect?: () => Promise<Client>,
  ) {}

  setTools(connection: McpConnection): void {
    this.connection = connection
  }

  async mcpStatus() {
    if (!this.client || this.stopped) return configuredMcpStatus(this.scope, this.connection)
    const { data } = await this.client.mcp.list({ location: { directory: this.scope.cwd } })
    return {
      supported: true,
      live: true,
      source: 'live' as const,
      canReconnect: true,
      servers: data.map((server) => ({
        name: server.name,
        status: server.status.status === 'needs_auth' ? 'needs-auth' : server.status.status,
        ...('error' in server.status ? { error: server.status.error } : {}),
      })),
    }
  }

  /** Whether no other server OpenCode loaded fits this tool name. When it cannot say, the person is asked. */
  private async nameIsOurs(action: string): Promise<boolean> {
    try {
      const { data } = await this.client!.mcp.list(
        { location: { directory: this.scope.cwd } },
        { signal: AbortSignal.timeout(MCP_LIST_TIMEOUT_MS) },
      )
      return !couldBeAnother(
        action,
        data.map((server) => server.name),
      )
    } catch {
      return false
    }
  }

  async reconnectMcp(name: string): Promise<void> {
    if (!this.client || this.stopped) throw new Error('OpenCode session is not running')
    await this.client.mcp.connect({ server: name, location: { directory: this.scope.cwd } })
  }

  async start(prompt: string, resume: string | null, attachments?: Attachment[]): Promise<void> {
    const client = await (this.connect?.() ?? this.startServer())
    // Stopped while its server started: the server is gone, so waiting for its events would only time out.
    if (this.stopped) return
    this.client = client
    await this.subscribe(client)
    const permissions = openCodePermissions(
      !this.readOnly ? this.settings.access : undefined,
      this.subagents?.offered !== false,
    )
    if (resume) {
      try {
        const saved = await client.session.get({ sessionID: resume })
        // OpenCode keeps the folder with the session and refuses every message once it is gone. The thread's folder may
        // have a new name since (a chat takes its title), and another chat may have the old one by now, so the session
        // always works where the thread does.
        if (!sameFolder((saved as Wire).location?.directory, this.scope.cwd))
          await client.session.move({ sessionID: resume, directory: this.scope.cwd } as never)
      } catch (e) {
        throw new ResumeUnavailable(`OpenCode cannot continue this session: ${(e as Error).message}`)
      }
      this.sessionId = resume
      // They replace the saved ones, so none clears a rule of an earlier access or Subagents setting.
      await client.session.update({ sessionID: resume, permissions } as never)
    } else {
      const model = openCodeModel(this.settings.model, this.settings.effort)
      const session = await client.session.create({
        location: { directory: this.scope.cwd },
        // OpenCode's built-in plan agent cannot edit, which is what background analysis needs.
        ...(this.readOnly ? { agent: 'plan' } : {}),
        ...(model ? { model } : {}),
        ...(permissions.length ? { permissions } : {}),
      } as never)
      this.sessionId = session.id
    }
    this.emit({
      kind: 'init',
      mcpServers: configuredMcpStatus(this.scope, this.connection, true, {
        provider: 'opencode',
        accountId: this.settings.accountId,
      }).servers,
      cwd: this.scope.cwd,
      model: this.settings.model || 'OpenCode default',
      providerSessionId: this.sessionId,
    })
    // A resumed session may still hold a goal from before (a crash, the OpenCode app): Ramu decides whether it stands.
    if (resume)
      void this.readGoal().then(
        (found) => found && this.goalReports.send(found),
        () => {},
      )
    await this.send(prompt, attachments)
  }

  private async startServer(): Promise<Client> {
    const env = {
      ...providerEnvironment('opencode', undefined, this.settings.accountId ?? 'default', this.scope.cwd),
      ...openCodeServerEnv(
        this.connection,
        undefined,
        this.connection
          ? openCodeMcpServers(
              sessionMcpServers(
                this.scope,
                this.connection,
                'opencode',
                this.settings.accountId,
                this.connection?.sharingProjectId,
              ),
            )
          : {},
      ),
    }
    const server = await startServer(this.scope.cwd, env)
    this.child = server.child
    // stop() ran while the server was still starting, when there was no child to kill yet.
    if (this.stopped) server.child.kill()
    server.child.once('exit', (code, signal) => {
      if (this.stopped) return
      const message = exitReason('OpenCode', code, signal, server.output.last())
      this.emit({ kind: 'error', message })
      this.turn?.done({ error: message })
      this.emit({ kind: 'state', state: 'failed' })
    })
    return OpenCode.make({
      baseUrl: server.url,
      ...(server.password
        ? { headers: { Authorization: `Basic ${Buffer.from(`opencode:${server.password}`).toString('base64')}` } }
        : {}),
    })
  }

  /** Listens before the first prompt so no event of the turn is missed. */
  private subscribe(client: Client): Promise<void> {
    return new Promise((ready, failed) => {
      let connected = false
      void (async () => {
        try {
          const slice = streamShare()
          for await (const event of client.event.subscribe({ signal: this.events.signal }) as AsyncIterable<Wire>) {
            const turn = slice.share()
            if (turn) await turn
            if (!connected && event.type === 'server.connected') {
              connected = true
              ready()
            }
            this.handle(event)
          }
        } catch (e) {
          if (!connected) failed(e)
          else if (!this.stopped) {
            this.emit({ kind: 'error', message: `Lost OpenCode's event stream: ${(e as Error).message}` })
            this.turn?.done({ error: (e as Error).message })
          }
        }
      })()
      // A stream that never connects would leave every turn waiting on events that cannot arrive.
      setTimeout(() => {
        if (connected) return
        connected = true
        this.events.abort()
        failed(
          new Error(
            `OpenCode's event stream did not connect within ${SUBSCRIBE_TIMEOUT_MS / 1000} seconds. Try again.`,
          ),
        )
      }, SUBSCRIBE_TIMEOUT_MS).unref?.()
    })
  }

  private files(attachments: Attachment[]) {
    return attachments.map((file) => ({ uri: pathToFileURL(file.path).href, name: file.name }))
  }

  /** The goal OpenCode holds for this session, or null; read through its goal plugin's RPC. */
  private async readGoal() {
    if (!this.client) return null
    const result = await this.client.rpc.call({
      rpcID: 'opencode.goal',
      method: 'get',
      input: { sessionID: this.sessionId },
    })
    return openCodeGoalReport((result as Wire).output)
  }

  /**
   * Runs one of OpenCode's slash commands. One that starts work opens a turn the way a prompt does; one that only
   * changes the goal (clear, pause) starts no execution, so it opens none and leaves no empty turn result behind.
   */
  private async command(name: string, text: string): Promise<void> {
    if (!this.client || this.stopped) throw new Error('OpenCode session is not running')
    const request = { sessionID: this.sessionId, name, text } as never
    if (name === 'goal' && /^(clear|pause)$/i.test(text)) {
      await this.client.session.command(request)
      return
    }
    const opened = !this.turn
    const done = this.beginTurn()
    try {
      await this.client.session.command(request)
    } catch (e) {
      // The command never ran, so its turn did nothing; the caller decides what the failure means.
      if (opened) done({ interrupted: true })
      throw e
    }
  }

  /** Opens a turn: one Ramu starts with a prompt, or one OpenCode starts itself (its goal loop's next round). */
  private beginTurn(): (outcome: Outcome) => void {
    if (this.turn) return this.turn.done
    this.text.clear()
    this.thinking.clear()
    this.tools = 0
    this.cost = 0
    this.tokens = null
    this.toolNames.clear()
    let done!: (outcome: Outcome) => void
    const outcome = new Promise<Outcome>((resolve) => (done = resolve))
    this.turn = { done, finished: outcome.then((o) => this.finish(o)) }
    this.emit({ kind: 'state', state: 'running' })
    return done
  }

  async send(prompt: string, attachments: Attachment[] = []): Promise<void> {
    if (this.turn) throw new Error('Wait for the current turn to finish, or interrupt it first.')
    if (!this.client || this.stopped) throw new Error('OpenCode session is not running')
    const done = this.beginTurn()
    try {
      await this.client.session.prompt({
        sessionID: this.sessionId,
        text: prompt,
        ...(attachments.length ? { files: this.files(attachments) } : {}),
      } as never)
    } catch (e) {
      done({ error: (e as Error).message })
    }
  }

  async steer(prompt: string, attachments: Attachment[] = []): Promise<void> {
    if (!this.client || this.stopped) throw new Error('There is no running turn to steer')
    if (!this.turn) throw new TurnEnded()
    await this.client.session.prompt({
      sessionID: this.sessionId,
      text: prompt,
      delivery: 'steer',
      ...(attachments.length ? { files: this.files(attachments) } : {}),
    } as never)
  }

  async interrupt(): Promise<void> {
    const turn = this.turn
    if (!turn || !this.client) return
    await this.client.session.interrupt({ sessionID: this.sessionId }).catch(() => {})
    this.cancelPending()
    await turn.finished
  }

  async stop(): Promise<void> {
    this.stopped = true
    this.cancelPending()
    this.events.abort()
    this.turn?.done({ interrupted: true })
    const child = this.child
    if (!child) return
    child.kill()
    // A server that ignores SIGTERM must not outlive the chat.
    if (child.exitCode === null && child.signalCode === null) {
      const timer = setTimeout(() => child.kill('SIGKILL'), 3000)
      timer.unref()
      child.once('exit', () => clearTimeout(timer))
    }
  }

  replyPermission(id: string, allow: boolean): void {
    if (!this.permissions.delete(id)) throw new Error('That request is no longer pending')
    const command = this.commands.get(id)
    this.commands.delete(id)
    const answer = () =>
      void this.client?.permission
        .reply({ sessionID: this.sessionId, requestID: id, decision: allow ? 'once' : 'reject' } as never)
        .catch(() => {})
    // OpenCode names no call with its request, so a heavy command's room frees when the turn ends.
    if (allow) whenRoom(this.gate, command, undefined, answer)
    else answer()
    this.resolved(id, allow ? 'allowed' : 'denied')
  }

  /** The shell command each pending permission request is for. */
  private readonly commands = new Map<string, string>()
  private subagents?: SubagentControl
  setSubagents(control: SubagentControl): void {
    this.subagents = control
  }
  private readonly agents = new Set<string>()
  /** A subagent call as the thread's subagent, from the call that starts it to its result. */
  private trackAgent(callId: string, input: Wire): void {
    this.agents.add(callId)
    const prompt = typeof input.prompt === 'string' ? input.prompt : ''
    this.emit({
      kind: 'agent',
      agentId: callId,
      toolUseId: callId,
      taskType: 'local_agent',
      name: String(input.description || prompt.split('\n')[0]!.slice(0, 80) || 'Sub-agent'),
      ...(typeof input.agent === 'string' ? { agentType: input.agent } : {}),
      ...(prompt ? { prompt } : {}),
      status: 'running',
      startedAt: Date.now(),
    })
  }
  private agentEnded(callId: string, status: 'completed' | 'failed', report: string): void {
    if (!this.agents.delete(callId)) return
    this.emit({
      kind: 'agent',
      agentId: callId,
      name: '',
      status,
      endedAt: Date.now(),
      ...(status === 'failed' ? { error: report } : report ? { summary: report } : {}),
    })
  }
  private gate?: CommandGate
  setCommandGate(gate: CommandGate): void {
    this.gate = gate
  }

  replyQuestion(id: string, answers: Record<string, string>): void {
    const form = this.forms.get(id)
    if (!form) throw new Error('That request is no longer pending')
    this.forms.delete(id)
    void this.client?.session.form
      .reply({ sessionID: this.sessionId, formID: id, answer: formAnswer(form, answers) } as never)
      .catch(() => {})
    this.resolved(id, 'answered')
  }

  private resolved(id: string, outcome: string): void {
    this.emit({ kind: 'request-resolved', requestId: id, outcome })
    if (!this.permissions.size && !this.forms.size && this.turn) this.emit({ kind: 'state', state: 'running' })
  }

  private cancelPending(): void {
    for (const id of this.permissions) this.emit({ kind: 'request-resolved', requestId: id, outcome: 'cancelled' })
    for (const id of this.forms.keys()) {
      void this.client?.session.form.cancel({ sessionID: this.sessionId, formID: id } as never).catch(() => {})
      this.emit({ kind: 'request-resolved', requestId: id, outcome: 'cancelled' })
    }
    this.permissions.clear()
    this.forms.clear()
  }

  private finish(outcome: Outcome): void {
    this.turn = undefined
    this.cancelPending()
    if (this.stopped) return
    const reply = [...this.text.values()].join('\n').trim()
    const error = outcome.error
    const match = error
      ? classifyLimit(error, { provider: 'opencode', channel: 'error' })
      : classifyLimit(reply, { provider: 'opencode', channel: 'reply', toolCalls: this.tools })
    if (match?.confidence === 'high')
      this.emit({ kind: 'usage', readings: [limitedReading(this.settings, error ?? reply)] })
    this.emit(
      {
        kind: 'result',
        isError: !!error || !!match,
        text: error ?? (match ? reply : outcome.interrupted ? 'cancelled' : 'end_turn'),
        costUsd: this.cost || null,
        ...(this.tokens ? { tokens: this.tokens } : {}),
      },
      limitSignal(match),
    )
  }

  /** Text and reasoning arrive as deltas; Ramu's events carry the whole message so far. */
  private grow(map: Map<string, string>, d: Wire, kind: 'text' | 'thinking', whole?: string): void {
    const key = `${d.assistantMessageID}:${d.ordinal ?? 0}`
    const text = whole ?? (map.get(key) ?? '') + (d.delta ?? '')
    map.set(key, text)
    this.emit({ kind, text, messageId: key })
  }

  private handle(event: Wire): void {
    const d: Wire = event.data ?? {}
    const own = d.sessionID === this.sessionId || d.form?.sessionID === this.sessionId
    if (this.stopped || !this.sessionId || !own) return
    switch (event.type) {
      case 'session.text.delta':
        return this.grow(this.text, d, 'text')
      case 'session.text.ended':
        return this.grow(this.text, d, 'text', d.text)
      // OpenCode names a new session from its first prompt; a sub-agent's session never gets here (`own` above).
      case 'session.renamed':
        return typeof d.title === 'string' && d.title.trim() ? this.emit({ kind: 'title', title: d.title }) : undefined
      case 'session.reasoning.delta':
        return this.grow(this.thinking, d, 'thinking')
      case 'session.reasoning.ended':
        return typeof d.text === 'string' ? this.grow(this.thinking, d, 'thinking', d.text) : undefined
      case 'session.tool.input.started':
        this.tools++
        this.toolNames.set(d.id, d.name)
        return this.emit({
          kind: 'tool-use',
          toolUseId: d.id,
          name: d.name,
          summary: d.name,
          toolKind: KINDS[String(d.name).toLowerCase()] ?? 'other',
          status: 'pending',
        })
      case 'session.tool.called':
        if (this.toolNames.get(d.id) === SUBAGENT_ACTION) this.trackAgent(d.id, d.input ?? {})
        return this.emit({
          kind: 'tool-use',
          toolUseId: d.id,
          name: this.toolNames.get(d.id) ?? 'tool',
          summary: toolSummary(d.input),
          input: JSON.stringify(d.input ?? {}, null, 2).slice(0, 256_000),
          status: 'in_progress',
        })
      case 'session.tool.success': {
        const failed = commandFailed(this.toolNames.get(d.id), d.metadata)
        const images = toolImages(d.content)
        this.agentEnded(d.id, failed ? 'failed' : 'completed', toolText(d.content))
        return this.emit({
          kind: 'tool-result',
          toolUseId: d.id,
          isError: failed,
          summary: toolText(d.content),
          status: failed ? 'failed' : 'completed',
          ...(images.length ? { content: images } : {}),
        })
      }
      case 'session.tool.failed': {
        const images = toolImages(d.content)
        this.agentEnded(d.id, 'failed', d.error?.message || toolText(d.content) || 'The sub-agent failed')
        return this.emit({
          kind: 'tool-result',
          toolUseId: d.id,
          isError: true,
          summary: d.error?.message || toolText(d.content) || 'Tool failed',
          status: 'failed',
          ...(images.length ? { content: images } : {}),
        })
      }
      case 'session.step.ended':
        this.cost += Number(d.cost) || 0
        this.tokens = addTokens(this.tokens, openCodeStepTokens(d.tokens))
        return
      // A round of OpenCode's own goal loop starts with no prompt from Ramu.
      case 'session.execution.started':
        if (!this.turn) this.beginTurn()
        return
      case 'rpc.opencode.goal.changed': {
        // A goal Ramu cannot read is left out rather than taken for a cleared one.
        const report = d.goal ? openCodeGoalReport(d.goal) : null
        if (report || !d.goal) this.goalReports.send(report)
        return
      }
      case 'session.execution.succeeded':
        return this.turn?.done({})
      case 'session.execution.failed':
        return this.turn?.done({ error: d.error?.message || 'OpenCode failed' })
      case 'session.execution.interrupted':
        return this.turn?.done({ interrupted: true })
      case 'permission.asked': {
        const shellCommand =
          ['bash', 'Bash', 'shell', 'command'].includes(d.action) &&
          d.resources?.length === 1 &&
          typeof d.resources[0] === 'string' &&
          d.resources[0] !== '*'
            ? (d.resources[0] as string)
            : undefined
        const answer = () =>
          void this.client?.permission
            .reply({
              sessionID: this.sessionId,
              requestID: d.id,
              decision: this.readOnly ? 'reject' : 'once',
            } as never)
            .catch(() => {})
        const ask = () => {
          this.permissions.add(d.id)
          if (shellCommand) this.commands.set(d.id, shellCommand)
          this.emit({
            kind: 'permission-request',
            requestId: d.id,
            toolName: d.action,
            title: d.message || `Allow ${d.action}?`,
            detail: (d.resources ?? []).join('\n'),
            ...(d.resources?.length && !d.resources.includes('*')
              ? {
                  approvalKey: permissionKey(d.action, d.resources),
                  approvalCommand: shellCommand,
                }
              : {}),
          })
          this.emit({ kind: 'state', state: 'needs-input' })
        }
        if (shellCommand && this.gate?.ciWait?.(shellCommand)) {
          // Never block a turn polling CI when Ramu delivers this pull request's check results.
          void this.client?.permission
            .reply({ sessionID: this.sessionId, requestID: d.id, decision: 'reject' } as never)
            .catch(() => {})
          return
        }
        if (d.action === SUBAGENT_ACTION && !this.readOnly) {
          const refused = this.subagents?.admit(typeof d.source?.id === 'string' ? d.source.id : undefined)
          if (refused)
            return void this.client?.permission
              .reply({ sessionID: this.sessionId, requestID: d.id, decision: 'reject', message: refused } as never)
              .catch(() => {})
        }
        if (this.readOnly) return answer()
        // OpenCode --auto approves asks once; explicit denies never reach this event.
        // Forms/questions remain interactive. Auto and full access approve too.
        if (this.settings.access === 'full' || this.settings.access === 'auto')
          return void whenRoom(this.gate, shellCommand, undefined, answer)
        // The calls Ramu decides on the host need no card, the same way for every provider.
        const { server, tool } = openCodeMcpCall(d.action)
        if (!registeredServer(this.connection, server) || !mcpCallSkipsCard(this.settings.access, server, tool))
          return ask()
        const turn = this.turn
        void this.nameIsOurs(d.action).then((ours) => {
          if (this.stopped || this.turn !== turn) return
          if (ours) answer()
          else ask()
        })
        return
      }
      case 'form.created': {
        const questions = formQuestions(d.form)
        if (!questions.length) return
        this.forms.set(d.form.id, d.form)
        this.emit({ kind: 'question', requestId: d.form.id, questions })
        return this.emit({ kind: 'state', state: 'needs-input' })
      }
    }
  }
}

/**
 * One OpenCode step's tokens from `session.step.ended`, as Ramu records Claude and Codex turns: cached reads count as
 * input and reasoning as output. A step without usable counts adds nothing.
 */
export function openCodeStepTokens(tokens: unknown): TurnTokens | null {
  if (!tokens || typeof tokens !== 'object') return null
  const t = tokens as {
    input?: unknown
    output?: unknown
    reasoning?: unknown
    cache?: { read?: unknown; write?: unknown }
  }
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null)
  const input = count(t.input),
    output = count(t.output)
  if (input === null || output === null) return null
  const cacheRead = count(t.cache?.read) ?? 0
  const cacheWrite = count(t.cache?.write) ?? 0
  return { input: input + cacheRead + cacheWrite, output: output + (count(t.reasoning) ?? 0), cacheRead, cacheWrite }
}
