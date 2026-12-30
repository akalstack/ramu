import { createHash } from 'node:crypto'
import type { PermissionOptions } from '../../agent/userRequests'
import { callAsks, type CallMode } from './asks'
import { canonical, connectionApplies } from './policy'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
  type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { forLogin } from '@ramu/shared/mcpUse'
import { redactSecrets } from '@ramu/shared/secrets'
import { describeOutward, maskSensitive, OUTWARD_CONTENT_LIMIT } from '@ramu/shared/outwardActions'
import type { MessageOrigin } from '@ramu/shared/types'
import { heartbeat } from '../../agent/toolRegistry'
import { McpToolCallError } from './errors'
import type { ExternalMcpGateway } from './gateway'
import type { ExternalMcpSession } from './policy'
import type { McpConnectorService } from './service'

/** A tool result as text for a later message, bounded like a tool result the agent reads. */
function clipResult(result: CallToolResult): string {
  const text = (result.content ?? []).map((part) => (part.type === 'text' ? part.text : `[${part.type}]`)).join('\n')
  return text.length > 20_000 ? `${text.slice(0, 20_000)}…` : text
}

/**
 * Provider-side server name. It deliberately does not start with `ramu`: permission modes and the ACP and OpenCode
 * tool-name rewrites trust that prefix, and an external tool must never inherit it.
 */
export const EXTERNAL_MCP_SERVER = 'shared_mcp'
/** Claude limits a full tool name to 64 characters; `mcp__shared_mcp__` takes 19 of them. */
const NAME_BUDGET = 64 - `mcp__${EXTERNAL_MCP_SERVER}__`.length

const safe = (value: string) => value.replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '')
const short = (value: string, length = 6) => createHash('sha256').update(value).digest('hex').slice(0, length)

/**
 * A deterministic provider-safe name. The connection ID, never its display name, keeps two servers with the same
 * name apart; the hash of the original tool name keeps two tools that sanitize to the same text apart.
 */
export function externalToolName(connection: Pick<McpConnectorConnection, 'id' | 'name'>, toolName: string) {
  const prefix = `${(safe(connection.name) || 'server').slice(0, 12)}-${short(connection.id)}`
  const room = NAME_BUDGET - prefix.length - 2
  const clean = safe(toolName)
  const tool =
    clean === toolName && clean.length <= room ? clean : `${clean.slice(0, Math.max(room - 7, 1))}-${short(toolName)}`
  return `${prefix}__${tool}`.slice(0, NAME_BUDGET)
}

/**
 * The connections a thread has already called, read from the names of the tools it used. A tool name carries the short
 * hash of its connection's id (see `externalToolName`), whatever prefix a provider adds in front of it.
 */
export function connectionsUsed(toolNames: Iterable<string>, connectionIds: Iterable<string>): Set<string> {
  const marks = [...connectionIds].map((id) => [id, `-${short(id)}__`] as const)
  const used = new Set<string>()
  for (const name of toolNames) for (const [id, mark] of marks) if (name.includes(mark)) used.add(id)
  return used
}

export interface ExternalToolEntry {
  name: string
  connectionId: string
  catalogRevision: string
  tool: Tool
}

export interface ExternalSessionSource {
  sessionId: string
  hostId: string
  provider: ExternalMcpSession['provider']
  accountId: string
  projectId: string | null
  role: ExternalMcpSession['role']
  externalToolsAllowed: boolean
  /** The chat app the thread answers, and whether its messages are the app owner's own. */
  chatApp?: ExternalMcpSession['chatApp']
  /** The chat's own narrowing of the connections it may use; undefined inherits project policy. */
  connectionIds?: string[]
}

/** Whether a launch for this provider and project has any connection worth offering. Contacts nothing. */
export function hasExternalConnections(service: McpConnectorService, source: ExternalSessionSource) {
  if (source.role === 'restricted' || !source.externalToolsAllowed) return false
  return service.policy.snapshot().connections.some(
    (connection) =>
      connection.enabled &&
      forLogin(connection, source.provider, source.accountId) &&
      (source.connectionIds === undefined || source.connectionIds.includes(connection.id)) &&
      connectionApplies(connection, {
        projectId: source.projectId,
        ...(source.chatApp ? { chatApp: source.chatApp } : {}),
      }),
  )
}

const IDLE_MS = 10 * 60_000
const RECENT_MS = 20_000

/**
 * Serves each chat's approved external tools on a separate MCP endpoint. Every list and call goes through the same
 * per-session gateway and policy, so a forged tool name or a stale catalog never reaches an upstream.
 */
export class ExternalSessionTools {
  private recent = new Map<string, { at: number; entries: ExternalToolEntry[] }>()
  private gateways = new Map<string, { gateway: ExternalMcpGateway; timer: ReturnType<typeof setTimeout> }>()

  constructor(
    private readonly service: () => McpConnectorService,
    /** Asks the person through the chat's existing approval card; resolves true only when they allow it. */
    private readonly approve: (
      sessionId: string,
      title: string,
      detail: string,
      signal: AbortSignal,
      options: PermissionOptions,
    ) => Promise<boolean>,
    /** Asks for a production deploy; false when refused. */
    private readonly approveProduction: (
      sessionId: string,
      title: string,
      detail: string,
      signal: AbortSignal,
    ) => Promise<boolean>,
    /**
     * Lets the agent go on while a card waits: `allowed` says whether this thread does (the person's setting to keep
     * working while waiting), and `deliver` hands it the outcome once the person answered.
     */
    private readonly later?: {
      allowed(sessionId: string): boolean
      deliver(sessionId: string, text: string, from: MessageOrigin): void
    },
    /** The access the thread acts with; without it, every tool that is not always allowed asks. */
    private readonly access: (sessionId: string) => CallMode['access'] = () => 'edits',
  ) {}

  /** The sessions whose agent has its own reviewer judging these calls (see `setReviewed`). */
  private reviewed = new Set<string>()
  /** Calls an agent's reviewer left to the person, by session: the tool's name and its arguments. */
  private escalated = new Map<string, { name: string; args: string }[]>()

  /** Whether the running agent judges MCP calls with its own reviewer, as told when it starts. */
  setReviewed(sessionId: string, reviewed: boolean) {
    this.escalated.delete(sessionId)
    if (reviewed) this.reviewed.add(sessionId)
    else this.reviewed.delete(sessionId)
  }

  /**
   * The agent's reviewer would not decide this call, so it waits for the person on Ramu's own card. Until that very call
   * comes, any other of the same tool asks too, so a changed argument never slips past.
   */
  escalate(sessionId: string, name: string, args: unknown) {
    const waiting = this.escalated.get(sessionId) ?? []
    this.escalated.set(sessionId, [...waiting, { name, args: canonical(args ?? {}) }].slice(-100))
  }

  private wasEscalated(sessionId: string, name: string, args: unknown): boolean {
    const waiting = this.escalated.get(sessionId) ?? []
    const same = waiting.findIndex((call) => call.name === name && call.args === canonical(args))
    if (same >= 0) this.escalated.set(sessionId, waiting.toSpliced(same, 1))
    return same >= 0 || waiting.some((call) => call.name === name)
  }

  private session(source: ExternalSessionSource): ExternalMcpSession {
    return {
      hostId: source.hostId,
      provider: source.provider,
      accountId: source.accountId,
      projectId: source.projectId,
      role: source.role,
      externalToolsAllowed: source.externalToolsAllowed,
      ...(source.chatApp ? { chatApp: source.chatApp } : {}),
      ...(source.connectionIds ? { connectionIds: source.connectionIds } : {}),
    }
  }

  /** A gateway is bound to one provider login and project, so a switch within a chat never reuses another's access. */
  private key(source: ExternalSessionSource) {
    return JSON.stringify([
      source.sessionId,
      source.provider,
      source.accountId,
      source.projectId,
      source.role,
      source.connectionIds ?? null,
      source.chatApp ?? null,
    ])
  }

  private gateway(source: ExternalSessionSource) {
    const service = this.service()
    const key = this.key(source)
    const existing = this.gateways.get(key)
    if (existing) {
      clearTimeout(existing.timer)
      existing.timer = this.expire(key)
      return existing.gateway
    }
    // A chat that switched login, provider or project no longer uses its earlier gateway: close it now, which also
    // stops any local server it started, rather than leaving it running until the idle timer.
    for (const other of [...this.gateways.keys()])
      if (other !== key && JSON.parse(other)[0] === source.sessionId) void this.closeKey(other)
    const gateway = service.gateway(
      source.sessionId,
      this.session(source),
      async ({ call, serverName, arguments: args, signal, production, everyCall, onShown }) => {
        const title = `${serverName}: ${call.toolName}`
        // The arguments in full up to the card's limit, credentials and sensitive values masked; an outward action's
        // recipients are listed on their own and never cut.
        const shown = maskSensitive(redactSecrets(JSON.stringify(args, null, 2)))
        const detail = [
          `Server: ${serverName}`,
          `Service account: ${call.serviceAccountId}`,
          `Provider login: ${call.accountId}`,
          `Action: ${call.action === 'write' ? 'may change data' : 'read'}`,
          `Arguments: ${shown.length > OUTWARD_CONTENT_LIMIT ? `${shown.slice(0, OUTWARD_CONTENT_LIMIT)}…` : shown}`,
        ].join('\n')
        const outward = describeOutward(call.toolName, args, { server: serverName, action: call.action })
        // Always allow would let production change without a person, so a production deploy never offers it.
        return production && !everyCall
          ? this.approveProduction(source.sessionId, title, detail, signal)
          : this.approve(source.sessionId, title, detail, signal, {
              ...(everyCall
                ? {}
                : {
                    always: () => service.allowTools(call.connectionId, call.toolName),
                    alwaysServer: { name: serverName, allow: () => service.allowTools(call.connectionId) },
                  }),
              ...(outward ? { outward } : {}),
              ...(onShown ? { onShown } : {}),
            })
      },
      undefined,
      (tool, alwaysAllowed) =>
        callAsks(tool, alwaysAllowed, {
          access: this.access(source.sessionId),
          reviewed: this.reviewed.has(source.sessionId),
        }),
    )
    this.gateways.set(key, { gateway, timer: this.expire(key) })
    return gateway
  }

  private expire(key: string) {
    const timer = setTimeout(() => {
      const entry = this.gateways.get(key)
      // A card the person has not answered yet, or a tool still working, is not idle.
      if (entry?.gateway.busy) entry.timer = this.expire(key)
      else void this.closeKey(key)
    }, IDLE_MS)
    timer.unref()
    return timer
  }

  private async closeKey(key: string) {
    const entry = this.gateways.get(key)
    if (!entry) return
    this.gateways.delete(key)
    this.recent.delete(key)
    clearTimeout(entry.timer)
    await entry.gateway.close()
  }

  /** Ends every upstream session a chat holds; called when it stops, fails or is deleted. */
  async closeSession(sessionId: string) {
    this.escalated.delete(sessionId)
    await Promise.allSettled(
      [...this.gateways.keys()].filter((key) => JSON.parse(key)[0] === sessionId).map((key) => this.closeKey(key)),
    )
  }

  async close() {
    await Promise.allSettled([...this.gateways.keys()].map((key) => this.closeKey(key)))
  }

  /** Every approved tool across the connections this chat may use. A connection that fails is skipped, not fatal. */
  async list(source: ExternalSessionSource, signal?: AbortSignal): Promise<ExternalToolEntry[]> {
    const gateway = this.gateway(source)
    const entries: ExternalToolEntry[] = []
    const taken = new Set<string>()
    for (const connection of this.service().policy.snapshot().connections) {
      if (!connection.enabled || !forLogin(connection, source.provider, source.accountId)) continue
      try {
        const found = await gateway.discover(connection.id, signal)
        for (const tool of found.tools) {
          let name = externalToolName(connection, tool.name)
          // A residual collision never merges two upstream tools under one name.
          if (taken.has(name)) name = `${name.slice(0, NAME_BUDGET - 7)}-${short(`${connection.id}:${tool.name}`)}`
          taken.add(name)
          entries.push({ name, connectionId: connection.id, catalogRevision: found.catalogRevision, tool })
        }
      } catch {
        // Not approved, out of scope, offline or signed out: the thread's setup list reports why.
      }
    }
    this.recent.set(this.key(source), { at: Date.now(), entries })
    return entries
  }

  /**
   * One call by the provider-safe name the agent sees. Every call goes through the chat's gateway, which checks the grant and catalog
   * revision and asks the person when the thread's access mode or the tool calls for it.
   */
  async invokeByName(
    source: ExternalSessionSource,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    onShown?: (requestId: string) => void,
  ): Promise<CallToolResult> {
    // Parallel calls resolve their tool from the list the model just saw; only a miss reads the catalogs again.
    const recent = this.recent.get(this.key(source))
    let entry =
      recent && Date.now() - recent.at < RECENT_MS ? recent.entries.find((item) => item.name === name) : undefined
    if (!entry) entry = (await this.list(source, signal)).find((item) => item.name === name)
    if (!entry) throw new Error('Unknown or unapproved external tool. Review access in Customize → MCP servers.')
    return this.gateway(source).invoke(
      entry.connectionId,
      entry.catalogRevision,
      entry.tool.name,
      args,
      signal,
      onShown,
      this.wasEscalated(source.sessionId, name, args),
    )
  }

  /**
   * One call by the agent. When the call needs the person's approval and the thread keeps working while it waits, the
   * agent is told so as soon as the card shows and goes on with other work; the call runs once the person allows it, and
   * its outcome reaches the agent as a message. Before the card shows, the call is the agent's to cancel; after, the
   * card is the person's to answer, and stopping the thread ends it.
   */
  async callFromAgent(
    source: ExternalSessionSource,
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<CallToolResult> {
    if (!this.later?.allowed(source.sessionId)) return this.invokeByName(source, name, args, signal)
    const later = this.later
    const own = new AbortController()
    const forward = () => own.abort(signal?.reason)
    signal?.addEventListener('abort', forward, { once: true })
    if (signal?.aborted) forward()
    let shown!: (requestId: string) => void
    const card = new Promise<string>((resolve) => (shown = resolve))
    const work = this.invokeByName(source, name, args, own.signal, (requestId) => {
      signal?.removeEventListener('abort', forward)
      shown(requestId)
    })
    const first = await Promise.race([
      work.then(
        (result) => ({ result }),
        (error: unknown) => ({ error }),
      ),
      card.then((requestId) => ({ requestId })),
    ])
    if ('result' in first) return first.result
    if ('error' in first) throw first.error
    const from = (title: string, detail: string): MessageOrigin => ({
      kind: 'ramu',
      title,
      values: { '0': name },
      detail,
    })
    void work.then(
      (result) => {
        const text = clipResult(result)
        later.deliver(
          source.sessionId,
          `Result of ${name}, which you called earlier and the person has now approved (request ${first.requestId}). It ran once; do not call it again.\n\n${text}`,
          from(result.isError ? '{0} failed after approval' : '{0} ran after approval', text),
        )
      },
      (error: unknown) => {
        const message = error instanceof Error ? error.message : 'The external tool could not be called.'
        // Stopped with the thread: the person ended the work, so nothing is sent to start it again.
        if (/cancelled|no longer active/i.test(message)) return
        const declined = /declined/i.test(message)
        const ran = error instanceof McpToolCallError && error.outcome !== 'tool-error'
        later.deliver(
          source.sessionId,
          declined
            ? `The person declined ${name}, which you called earlier (request ${first.requestId}). It did not run. Do not retry it; ask the person if it still matters.`
            : `${name}, which you called earlier (request ${first.requestId}), ${ran ? 'failed' : 'did not run'}: ${message}`,
          from(declined ? '{0} was declined' : ran ? '{0} failed after approval' : '{0} did not run', message),
        )
      },
    )
    return {
      content: [
        {
          type: 'text' as const,
          text: `Waiting for the person to approve this on the card in the thread (request ${first.requestId}). Nothing was sent yet. Carry on with work that does not depend on it; the result arrives as a message once they answer. Do not call it again.`,
        },
      ],
    }
  }

  private build(source: ExternalSessionSource) {
    const server = new Server({ name: EXTERNAL_MCP_SERVER, version: '0.1.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async (_request, extra) => ({
      tools: (await this.list(source, extra.signal)).map((entry) => {
        const connection = this.service()
          .policy.snapshot()
          .connections.find((item) => item.id === entry.connectionId)
        return {
          name: entry.name,
          description: `[${connection?.name ?? 'External server'}] ${entry.tool.description ?? entry.tool.name}`.slice(
            0,
            4000,
          ),
          inputSchema: entry.tool.inputSchema,
        }
      }),
    }))
    server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
      const beat = heartbeat(extra)
      const failure = (message: string) => ({ isError: true, content: [{ type: 'text' as const, text: message }] })
      try {
        return await this.callFromAgent(
          source,
          request.params.name,
          (request.params.arguments ?? {}) as Record<string, unknown>,
          extra.signal,
        )
      } catch (error) {
        // Gateway errors are already sanitized; never copy anything else upstream-shaped.
        return failure(error instanceof Error ? error.message : 'The external tool could not be called.')
      } finally {
        clearInterval(beat)
      }
    })
    return server
  }

  /** One stateless request, like the Ramu endpoint. */
  async serve(source: ExternalSessionSource, req: IncomingMessage, res: ServerResponse, body: unknown) {
    const server = this.build(source)
    // Claude Code gives up on a call that says nothing for five minutes, so its calls are answered as a stream that can
    // carry a sign of life while the person decides or the tool works; other clients keep plain JSON.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: source.provider !== 'claude-code',
    })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    try {
      await server.connect(transport)
      await transport.handleRequest(req, res, body)
    } catch {
      if (!res.headersSent) res.writeHead(500).end()
    }
  }
}
