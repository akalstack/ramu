import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { ToolListChangedNotificationSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js'
import { toolDeploy } from '@ramu/shared/deployActions'
import type { McpConnectorConnection } from '@ramu/shared/mcp'
import { McpConnectorPolicy, mcpConnectorCatalogRevision, type ExternalMcpSession } from './policy'
import { needsPerson } from './asks'
import { CallQueue } from './callQueue'
import { accessAsked, toolNeedsAccess } from './toolScopes'
import {
  connectionProblem,
  McpAnswerTooLarge,
  McpConnectorConnectionError,
  McpToolCallError,
  sessionEnded,
  toolCallProblem,
  wasDropped,
} from './errors'

export interface ExternalMcpCall {
  id: string
  sessionId: string
  hostId: string
  connectionId: string
  serviceAccountId: string
  provider: ExternalMcpSession['provider']
  accountId: string
  projectId: string | null
  revision: string
  catalogRevision: string
  toolName: string
  action: 'read' | 'write'
  outcome: 'pending' | 'completed' | 'tool-error' | 'unknown'
}

interface Catalog {
  tools: Tool[]
  revision: string
}

interface Connection {
  client: Client
  revision: string
  /** The tools as last read and checked, and when that read began. */
  catalog?: Catalog & { at: number }
  /** Counts the server's notices that its tools changed, so a read one arrived during is not kept. */
  changes: number
}

/** Each step has its own limit, so a slow connect or a person who takes a while leaves the call all of its time. */
const CONNECT_MS = 60_000
const LIST_MS = 60_000
/** A call may be silent this long; each sign of progress starts it again, up to the most a call may take. */
const CALL_SILENT_MS = 60_000
const CALL_MOST_MS = 15 * 60_000
/**
 * How long a checked tool list is used without reading it again. A server says when its tools change, and one that
 * does not is found out within this time.
 */
const CATALOG_FRESH_MS = 60_000
const READS_SIDE_BY_SIDE = 4
/** A pause a service asks for that is worth sitting out before a call instead of failing it. */
const SHORT_PAUSE_MS = 10_000
/** A command that ended by itself this often within the window is not started again until the window has passed. */
const MOST_CRASHES = 3
const CRASH_WINDOW_MS = 5 * 60_000

const readsOnly = (tool: Tool) => tool.annotations?.readOnlyHint === true

/** Waits for shared work without tying it to this caller: one that stops leaves it running for the others. */
function whileWanted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}

/** Dependencies belong to the execution host. No transport factory or approval resolver comes from tool arguments. */
export interface ExternalMcpGatewayHost {
  /** Create an isolated upstream session. Resolve secret refs on the host; never forward a provider bearer token. */
  connect(connection: McpConnectorConnection, session: ExternalMcpSession, signal: AbortSignal): Promise<Client>
  /** Persist before sending a write. Records omit arguments, results, URLs and credentials. */
  record(call: ExternalMcpCall): void
  /** Told what a connection attempt or tool listing found: why the server cannot be used, or null once it answers. */
  found?(connection: McpConnectorConnection, failure: McpConnectorConnectionError | null): void
  /** Told when a server's tools began or stopped to differ from those the person accepted. */
  toolsChanged?(connection: McpConnectorConnection): void
  /**
   * Whether a call waits for the person, by the session's access mode or by what the owner lets a chat app's sender do.
   * `every-time` is one no lasting yes covers. Without it, every tool that is not always allowed asks.
   */
  asks?(
    tool: Tool,
    alwaysAllowed: boolean,
    call: { connectionId: string; arguments: Record<string, unknown>; unchanged: boolean },
  ): boolean | 'every-time'
  /**
   * Asks the person. A production deploy comes here even when the tool is always allowed: it asks outside Full access,
   * and offers nothing lasting. `everyCall` is a tool whose maker wants a person in each call, so it offers none either.
   */
  approve(input: {
    call: ExternalMcpCall
    serverName: string
    arguments: Record<string, unknown>
    signal: AbortSignal
    production: boolean
    everyCall: boolean
    /** Called once the person's card is shown, with its request ID. */
    onShown?: (requestId: string) => void
  }): Promise<boolean>
}

/** External discovery and invocation stay outside the trusted Ramu ToolRegistry.
 * A gateway instance belongs to exactly one execution-server session, including helpers/background jobs.
 * It never retries a call: a lost write response is an unknown outcome, not a failed write to replay. */
export class ExternalMcpGateway {
  private connections = new Map<string, Connection>()
  private closed = false
  private abort = new AbortController()
  private queues = new Map<string, CallQueue>()
  /** Connecting and reading the tools of one connection, shared by every call that waits for it. */
  private preparing = new Map<string, { revision: string; work: Promise<Catalog & { entry: Connection }> }>()
  /** Until when a service asked to be left alone. */
  private pausedUntil = new Map<string, number>()
  private crashes = new Map<string, number[]>()
  private calls = 0

  constructor(
    private readonly sessionId: string,
    private readonly session: ExternalMcpSession,
    private readonly policy: McpConnectorPolicy,
    private readonly host: ExternalMcpGatewayHost,
  ) {
    // A caller retaining its session object cannot widen the gateway after construction.
    this.session = structuredClone(session)
  }

  private definition(connectionId: string) {
    const connection = this.policy.snapshot().connections.find((entry) => entry.id === connectionId)
    if (!connection) throw new Error('Unknown MCP connector connection')
    // Before upstream discovery, reject out-of-scope and restricted sessions. An approval may still be pending.
    const access = this.policy.access(this.session, connectionId)
    if (access.status !== 'not-checked')
      throw new Error('reason' in access ? access.reason : 'Recheck MCP connector access')
    return connection
  }

  /** Ends with the session, with whoever asked, and after `ms` where a step has a limit of its own. */
  private signal(signal?: AbortSignal, ms?: number) {
    if (this.closed) throw new Error('MCP connector session is closed')
    const combined = AbortSignal.any([
      this.abort.signal,
      ...(ms === undefined ? [] : [AbortSignal.timeout(ms)]),
      ...(signal ? [signal] : []),
    ])
    combined.throwIfAborted()
    return combined
  }

  /** Whether a call is under way, a card waiting for the person included. */
  get busy() {
    return this.calls > 0
  }

  /** A session that was closed or stopped says nothing about the server; one that ran out of time does. */
  private failed(connection: McpConnectorConnection, error: unknown) {
    if (!(error instanceof McpConnectorConnectionError)) return
    if (error.detail.retryAfter) this.pausedUntil.set(connection.id, Date.now() + error.detail.retryAfter * 1000)
    if (!this.abort.signal.aborted) this.host.found?.(connection, error)
  }

  /** Sends nothing to a service while the pause it asked for lasts. */
  private async pause(connectionId: string, signal: AbortSignal) {
    const left = (this.pausedUntil.get(connectionId) ?? 0) - Date.now()
    if (left <= 0) return
    if (left > SHORT_PAUSE_MS)
      throw new McpConnectorConnectionError('service-unavailable', 429, undefined, {
        retryAfter: Math.ceil(left / 1000),
      })
    await sleep(left, undefined, { signal })
  }

  private forget(connectionId: string, entry: Connection) {
    if (this.connections.get(connectionId) === entry) this.connections.delete(connectionId)
    void entry.client.close().catch(() => {})
  }

  private recentCrashes(connectionId: string) {
    return (this.crashes.get(connectionId) ?? []).filter((at) => at > Date.now() - CRASH_WINDOW_MS)
  }

  private crashed(connection: McpConnectorConnection) {
    if (connection.transport.type === 'stdio')
      this.crashes.set(connection.id, [...this.recentCrashes(connection.id), Date.now()])
  }

  private async connect(connection: McpConnectorConnection) {
    const existing = this.connections.get(connection.id)
    if (existing?.revision === connection.revision) return existing
    if (existing) {
      this.connections.delete(connection.id)
      await existing.client.close()
    }
    if (this.recentCrashes(connection.id).length >= MOST_CRASHES)
      throw new McpConnectorConnectionError('service-unavailable', undefined, undefined, { start: 'stopped' })
    const signal = this.signal(undefined, CONNECT_MS)
    let client: Client
    try {
      client = await this.host.connect(connection, structuredClone(this.session), signal)
    } catch (error) {
      if (error instanceof McpConnectorConnectionError) {
        if (error.detail.start === 'exited') this.crashed(connection)
        throw error
      }
      // eslint-disable-next-line preserve-caught-error -- upstream causes may contain credentials
      throw new Error('Unable to connect to the external service. Check its setup and sign-in.')
    }
    try {
      signal.throwIfAborted()
      if (this.definition(connection.id).revision !== connection.revision)
        throw new Error('Connection changed during setup')
      const entry: Connection = { client, revision: connection.revision, changes: 0 }
      // An upstream that exits or drops its stream is forgotten, so the next call starts a fresh session instead of
      // writing into a closed one.
      const previous = client.onclose
      client.onclose = () => {
        previous?.()
        if (this.connections.get(connection.id) !== entry) return
        this.connections.delete(connection.id)
        this.crashed(connection)
      }
      client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
        entry.changes++
        delete entry.catalog
      })
      this.connections.set(connection.id, entry)
      return entry
    } catch (error) {
      await client.close().catch(() => {})
      throw error
    }
  }

  private async catalog(connection: McpConnectorConnection, entry: Connection): Promise<Catalog> {
    const signal = this.signal(undefined, LIST_MS)
    const at = Date.now()
    const { changes } = entry
    const tools: Tool[] = []
    const names = new Set<string>()
    const cursors = new Set<string>()
    let cursor: string | undefined
    for (let page = 0; page < 20; page++) {
      const result = await entry.client
        .listTools(cursor ? { cursor } : {}, { signal, timeout: 15_000 })
        .catch((error: unknown) => {
          // Without its cause: that may contain credentials. A client that closed since it was chosen says only that.
          if (this.connections.get(connection.id) !== entry) throw sessionEnded()
          const problem = connectionProblem(error)
          // It answered at this address before, so not found means the service ended the session.
          throw problem.kind === 'wrong-address' ? sessionEnded(problem.statusCode) : problem
        })
      for (const tool of result.tools) {
        if (names.has(tool.name)) throw new Error('Upstream returned duplicate tool names')
        names.add(tool.name)
        tools.push(tool)
      }
      if (tools.length > 2000 || Buffer.byteLength(JSON.stringify(tools)) > 2 * 1024 * 1024)
        throw new Error('Upstream catalog exceeds MCP connector limits')
      if (!result.nextCursor) {
        this.host.found?.(connection, null)
        // Stable ordering avoids invalidating grants just because pages were reordered.
        tools.sort((a, b) => a.name.localeCompare(b.name))
        const revision = mcpConnectorCatalogRevision(tools)
        if (this.definition(connection.id).revision !== connection.revision)
          throw new Error('Connection changed while reading tools')
        if (this.policy.observe(connection.id, connection.revision, revision, tools))
          this.host.toolsChanged?.(connection)
        if (entry.changes === changes) entry.catalog = { tools, revision, at }
        return { tools, revision }
      }
      if (cursors.has(result.nextCursor)) throw new Error('Upstream repeated a catalog cursor')
      cursors.add(result.nextCursor)
      cursor = result.nextCursor
    }
    throw new Error('Upstream catalog has too many pages')
  }

  /**
   * A connection with its checked tools: the list read a moment ago, unless `fresh` asks for a new one. Nothing has
   * been sent to a tool yet, so one that dropped, or whose session the service had ended, is connected once more.
   */
  private ready(
    connection: McpConnectorConnection,
    signal: AbortSignal,
    fresh = false,
  ): Promise<Catalog & { entry: Connection }> {
    const running = this.preparing.get(connection.id)
    if (running?.revision === connection.revision) return whileWanted(running.work, signal)
    const entry = this.connections.get(connection.id)
    if (!fresh && entry?.revision === connection.revision && entry.catalog) {
      const { tools, revision, at } = entry.catalog
      if (Date.now() - at < CATALOG_FRESH_MS) return Promise.resolve({ tools, revision, entry })
    }
    const work = this.prepare(connection).finally(() => {
      if (this.preparing.get(connection.id)?.work === work) this.preparing.delete(connection.id)
    })
    this.preparing.set(connection.id, { revision: connection.revision, work })
    return whileWanted(work, signal)
  }

  private async prepare(connection: McpConnectorConnection) {
    for (let again = false; ; again = true) {
      let entry: Connection | undefined
      try {
        await this.pause(connection.id, this.abort.signal)
        entry = await this.connect(connection)
        return { ...(await this.catalog(connection, entry)), entry }
      } catch (error) {
        const dropped = wasDropped(error)
        if (dropped && entry) this.forget(connection.id, entry)
        if (dropped && !again && !this.abort.signal.aborted) continue
        this.failed(connection, error)
        throw error
      }
    }
  }

  /** Host administration uses this only after explicit Connect/Check; it does not approve tools. */
  async inspect(connectionId: string, signal?: AbortSignal, fresh = false) {
    const connection = this.definition(connectionId)
    const { tools, revision } = await this.ready(connection, this.signal(signal), fresh)
    return { connectionId, revision: connection.revision, catalogRevision: revision, tools: structuredClone(tools) }
  }

  /** Session discovery reveals only tools with current grants, using the same policy as invocation. */
  async discover(connectionId: string, signal?: AbortSignal, fresh = false) {
    const catalog = await this.inspect(connectionId, signal, fresh)
    const tools = catalog.tools.filter((tool) => {
      try {
        this.policy.authorize(this.session, connectionId, catalog.catalogRevision, tool)
        return true
      } catch {
        return false
      }
    })
    return { ...catalog, tools }
  }

  private queue(connectionId: string) {
    const queue = this.queues.get(connectionId) ?? new CallQueue(READS_SIDE_BY_SIDE)
    this.queues.set(connectionId, queue)
    return queue
  }

  async invoke(
    connectionId: string,
    toolName: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    onShown?: (requestId: string) => void,
    /** The agent's own reviewer left this call to the person. */
    leftToPerson = false,
  ): Promise<CallToolResult> {
    // Do not pass a mutable arguments object to an asynchronous approval or upstream call.
    const argumentsCopy = structuredClone(args)
    if (Buffer.byteLength(JSON.stringify(argumentsCopy)) > 256 * 1024)
      throw new Error('Tool arguments exceed MCP connector limits')
    const wanted = this.signal(signal)
    this.calls++
    try {
      const connection = this.definition(connectionId)
      let current = await this.ready(connection, wanted)
      const named = () => current.tools.find((entry) => entry.name === toolName)
      // The caller may know a newer list than the one kept here.
      if (!named()) current = await this.ready(connection, wanted, true)
      const upstream = named()
      if (!upstream) throw new Error('Unknown upstream tool')
      const catalogRevision = current.revision
      const permission = this.policy.authorize(this.session, connectionId, catalogRevision, upstream)
      /** The tool as the person's rules see it, whether this call of it deploys to production, and whether it asks. */
      const judge = (
        listed: Tool,
        revision: string,
        { alwaysAllowed, unchanged }: { alwaysAllowed: boolean; unchanged: boolean },
      ) => {
        const tool = this.policy.withAcceptedMarks(connectionId, revision, listed)
        const production = toolDeploy(tool, argumentsCopy) === 'production'
        const host = this.host.asks?.(tool, alwaysAllowed, { connectionId, arguments: argumentsCopy, unchanged })
        const asks = production || (leftToPerson && !alwaysAllowed) || (host ?? (!alwaysAllowed || needsPerson(tool)))
        return { tool, production, asks: !!asks, everyCall: needsPerson(tool) || host === 'every-time' }
      }
      const { tool, production, asks, everyCall } = judge(upstream, catalogRevision, permission)
      const call: ExternalMcpCall = {
        id: randomUUID(),
        sessionId: this.sessionId,
        hostId: this.session.hostId,
        connectionId,
        serviceAccountId: connection.serviceAccountId,
        provider: this.session.provider,
        accountId: this.session.accountId,
        projectId: this.session.projectId,
        revision: connection.revision,
        catalogRevision,
        toolName,
        action: permission.action,
        outcome: 'pending',
      }
      // The person may take as long as they like: no limit runs, and no other call waits, while the card is open.
      if (
        asks &&
        !(await this.host.approve({
          call: structuredClone(call),
          serverName: connection.name,
          arguments: structuredClone(argumentsCopy),
          signal: wanted,
          production,
          everyCall,
          ...(onShown ? { onShown } : {}),
        }))
      )
        throw new Error('MCP connector tool approval was declined')
      return await this.queue(connectionId).run(readsOnly(tool), wanted, async () => {
        await this.pause(connectionId, wanted)
        const { entry, revision, tools } = await this.ready(connection, wanted)
        const now = tools.find((listed) => listed.name === toolName)
        if (!now) throw new Error('Unknown upstream tool')
        // The person answered for the tool the card was made from; what else the server changed is nothing to this call.
        if (asks && mcpConnectorCatalogRevision(now) !== mcpConnectorCatalogRevision(upstream))
          throw new Error('This tool changed while you were asked about it. Try the call again.')
        // Approval and waiting in line take time; repeat revision, scope and grant checks at dispatch.
        const checked = this.policy.authorize(this.session, connectionId, revision, now)
        if (
          checked.revision !== call.revision ||
          checked.action !== permission.action ||
          // Always allow may have been chosen on the card itself; a stricter choice or mode since then still counts.
          (!asks && judge(now, revision, checked).asks)
        )
          throw new Error('Connection or tool permissions changed during approval')
        wanted.throwIfAborted()
        return this.dispatch(connection, entry, call, argumentsCopy, readsOnly(tool), wanted)
      })
    } catch (error) {
      // The reason a stop carries is whoever stopped it's own; a call that was sent already says what is known of it.
      if (!wanted.aborted || error instanceof McpToolCallError) throw error
      throw new Error('The call was cancelled before it was sent.', { cause: error })
    } finally {
      this.calls--
    }
  }

  /** Sends one checked call, once. Whatever happens to it after this, it is never sent again. */
  private async dispatch(
    connection: McpConnectorConnection,
    entry: Connection,
    call: ExternalMcpCall,
    args: Record<string, unknown>,
    readOnly: boolean,
    signal: AbortSignal,
  ): Promise<CallToolResult> {
    this.host.record(structuredClone(call))
    const { transport } = connection
    // It gave its tools without a sign-in, so a refusal is about this tool and not about the server.
    const open = transport.type === 'http' && !Object.keys(transport.headerSecretRefs).length
    let result: CallToolResult
    try {
      result = (await entry.client.callTool({ name: call.toolName, arguments: args }, undefined, {
        signal,
        timeout: CALL_SILENT_MS,
        maxTotalTimeout: CALL_MOST_MS,
        resetTimeoutOnProgress: true,
        // Asking for progress is what makes a server report it.
        onprogress: () => {},
      })) as CallToolResult
      if (Buffer.byteLength(JSON.stringify(result)) > 2 * 1024 * 1024) throw new McpAnswerTooLarge()
      const asked = accessAsked(result)
      if (asked) throw asked
    } catch (error) {
      // Do not surface upstream messages: they can contain headers, URLs, arguments or credentials.
      const problem = toolCallProblem(
        !signal.aborted && open && connectionProblem(error).kind === 'sign-in-required' ? toolNeedsAccess() : error,
        readOnly,
        signal.aborted,
      )
      if (problem.sessionEnded) this.forget(connection.id, entry)
      if (problem.connection && !signal.aborted) this.failedCall(connection, entry, problem.connection)
      // The durable pending record still identifies an uncertain call if updating it fails.
      try {
        this.host.record({ ...call, outcome: problem.outcome })
      } catch {
        // Never let a bookkeeping failure turn an unknown write into a retryable failure.
      }
      throw problem
    }
    try {
      this.host.record({ ...call, outcome: result.isError ? 'tool-error' : 'completed' })
    } catch {
      throw new Error(
        'The service responded, but its outcome could not be saved. Inspect the service before trying again.',
      )
    }
    return result
  }

  /** One tool the account may not use, or a busy service, says nothing about the server's other tools. */
  private failedCall(connection: McpConnectorConnection, entry: Connection, problem: McpConnectorConnectionError) {
    const neverReached = problem.statusCode === undefined
    if (
      problem.kind !== 'sign-in-required' &&
      !neverReached &&
      !problem.detail.moreAccess &&
      !problem.detail.retryAfter
    )
      return
    // The next call reads the tools first, which says whether the server works again.
    entry.catalog = undefined
    this.failed(connection, problem)
  }

  async close() {
    this.closed = true
    this.abort.abort()
    const connections = [...this.connections.values()]
    this.connections.clear()
    await Promise.allSettled(connections.map((entry) => entry.client.close()))
  }
}
