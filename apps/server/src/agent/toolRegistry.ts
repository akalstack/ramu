import { z } from 'zod'
import { toolQuery, toolResultLimit } from '../toolInputs'
import { currentToolCall, currentToolName, removedTool } from '@ramu/shared/toolNames'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { CallToolRequestSchema, type CallToolRequest, type CallToolResult } from '@modelcontextprotocol/sdk/types.js'

type Entry = {
  name: string
  description: string
  schema: z.ZodObject
  handler: (args: never, extra: never) => CallToolResult | Promise<CallToolResult>
}
/** The tools an agent must always see, loaded up front where the provider lets Ramu choose. */
export const ALWAYS_LOADED: ReadonlySet<string> = new Set([
  'ask_user',
  'question_status',
  'close_question',
  // Always loaded: an agent that never finds it asks for the secret in chat.
  'request_secret',
  // Always loaded: an agent that never finds it asks for a sign-in in chat, and the thread never says it needs you.
  'request_action',
  'set_goal',
  'get_goal',
  'update_goal',
  // Registered only when the advisor setting is on, whose instructions ask for calls at fixed points in every task.
  'advisor',
  // Only registered where the provider runs background commands Ramu tracks. It is called as a reply ends, when an
  // agent that has to search for it ends the reply without it.
  'background_wait',
  // The session's instructions are short because this has the rest; an agent that cannot find it would guess.
  'tool_guide',
])
/**
 * Runs around every call, direct or through tool_invoke: `before` may refuse it (a project that asks before what the
 * autonomy policy would run by itself), `after` sees what succeeded (the activity list with Undo), and `deliver` shapes
 * what the agent receives (a long result cut to its head and tail).
 */
export interface ToolCallHooks {
  before?: (name: string, args: unknown, signal?: AbortSignal) => Promise<void>
  after?: (name: string, args: unknown, result: CallToolResult) => void
  deliver?: (name: string, result: CallToolResult) => CallToolResult
}
/** A part of the catalog an endpoint serves: the always-loaded tools, or everything else. */
export type ToolSubset = 'always' | 'deferred'
const words = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const ALIASES: Record<string, string> = {
  memory: 'remember recall preferences knowledge notes',
  skill: 'procedure workflow learn reusable',
  routine: 'calendar recurring reminder cron wait when until deadline notify',
  review: 'diff feedback discussion',
  advisor: 'advice consult opinion',
  resources: 'memory cpu processor ram load room slow busy idle stop free kill process server usage',
  scratchpad: 'scratch temp temporary tmp scripts drafts logs downloads helper files folder',
  storage: 'disk space full cleanup clean worktree cache node_modules trash logs recordings delete free',
  session: 'history transcript',
  repository: 'project folder code clone register',
  request: 'secret token password credential key pin login',
  theme: 'palette colors colours appearance dark light look style',
  settings: 'preferences option configure default toggle turn on off ramu',
  artifact:
    'interactive page visual chart simulation calculator diagram prototype playground explorer walkthrough visualize tracker dashboard',
}
/** How often a call still running tells its client it is alive, well inside Claude Code's five silent minutes. */
export const HEARTBEAT_MS = 60_000
type ProgressExtra = {
  _meta?: { progressToken?: string | number }
  sendNotification?: (notification: {
    method: 'notifications/progress'
    params: { progressToken: string | number; progress: number }
  }) => Promise<void>
}
/**
 * A wait for the person (a question, an approval, a command to finish) can run for hours with nothing to say. A client
 * that asked for progress hears of it each minute, so it does not give up on a call that is still waiting.
 */
export function heartbeat(extra: ProgressExtra | undefined): NodeJS.Timeout | undefined {
  const token = extra?._meta?.progressToken
  const send = extra?.sendNotification
  if (token === undefined || !send) return undefined
  let progress = 0
  const timer = setInterval(() => {
    progress += 1
    void send({ method: 'notifications/progress', params: { progressToken: token, progress } }).catch(() => {})
  }, HEARTBEAT_MS)
  timer.unref?.()
  return timer
}
const reply = (value: unknown): CallToolResult => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })
const refused = (error: unknown): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: error instanceof Error ? error.message : String(error) }],
})

/**
 * Answers calls by a tool's old name or inputs as the tool takes them now, without listing the old ones. It runs before
 * the arguments are checked, since the check would silently drop an input the tool no longer names. Call it before the
 * first tool is registered.
 */
export function acceptOldToolNames(target: McpServer): void {
  const protocol = target.server
  const setRequestHandler = protocol.setRequestHandler.bind(protocol) as (schema: unknown, handler: unknown) => void
  type Answer = (request: CallToolRequest, extra: unknown) => unknown
  protocol.setRequestHandler = ((schema: unknown, handler: Answer) =>
    setRequestHandler(
      schema,
      schema !== CallToolRequestSchema
        ? handler
        : (request: CallToolRequest, extra: unknown) => {
            // A session that began before it was removed still lists it.
            const removed = removedTool(request.params.name)
            if (removed) return refused(removed)
            let call: ReturnType<typeof currentToolCall>
            try {
              call = currentToolCall(request.params.name, request.params.arguments)
            } catch (error) {
              return refused(error)
            }
            const params = { ...request.params, name: call.name, arguments: call.args as Record<string, unknown> }
            return handler({ ...request, params }, extra)
          },
    )) as typeof protocol.setRequestHandler
}

/** A request-local catalog built from the same registrations as direct MCP tools.
 * No arbitrary method dispatch, provider tools, or external MCP catalogs enter it. */
export class ToolRegistry {
  private entries = new Map<string, Entry>()
  readonly server: McpServer
  constructor(
    private readonly target: McpServer,
    private readonly deferred: boolean,
    /** Serve only part of the catalog, for a provider that loads the two parts differently (OpenCode). */
    private readonly subset?: ToolSubset,
    private readonly hooks: ToolCallHooks = {},
  ) {
    acceptOldToolNames(target)
    this.server = new Proxy(target, {
      get: (object, key) => (key === 'registerTool' ? this.register.bind(this) : Reflect.get(object, key, object)),
    })
  }
  private register(
    name: string,
    config: { description?: string; inputSchema?: z.ZodRawShape },
    handler: Entry['handler'],
  ) {
    // A second tool under one name would silently replace the first in search; fail where it is registered instead.
    if (this.entries.has(name)) throw new Error(`Tool ${name} is already registered`)
    if (this.subset && ALWAYS_LOADED.has(name) !== (this.subset === 'always')) return { remove: () => {} }
    const schema = z.object(config.inputSchema ?? {})
    this.entries.set(name, { name, description: config.description ?? '', schema, handler })
    if (!this.deferred || ALWAYS_LOADED.has(name))
      return this.target.registerTool(
        name,
        // Listed directly, a provider with its own tool search (Claude) may still defer it; the tools an agent must
        // always see load up front instead. Other providers ignore the marker.
        ALWAYS_LOADED.has(name) ? { ...config, _meta: { 'anthropic/alwaysLoad': true } } : config,
        async (args, extra) => this.run(name, handler, args, extra),
      )
    return { remove: () => this.entries.delete(name) }
  }
  search(query: string, limit = 5) {
    const named = currentToolName(query.trim())
    const terms = [...new Set(words(named))]
    return [...this.entries.values()]
      .map((entry) => {
        const nameWords = words(entry.name),
          descriptionWords = words(`${entry.description} ${ALIASES[entry.name.split('_')[0]!] ?? ''}`)
        const score =
          entry.name === named
            ? 1000
            : terms.reduce(
                (score, term) =>
                  score +
                  (nameWords.includes(term) ? 8 : 0) +
                  (descriptionWords.some((word) => word === term || (term.length > 3 && word.startsWith(term)))
                    ? 1
                    : 0),
                0,
              )
        return { entry, score }
      })
      .filter(({ score }) => !terms.length || score > 0)
      .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
      .slice(0, limit)
      .map(({ entry }) => ({
        name: entry.name,
        description: entry.description,
        inputSchema: z.toJSONSchema(entry.schema, { unrepresentable: 'any' }),
      }))
  }
  async invoke(name: string, args: unknown, extra: unknown): Promise<CallToolResult> {
    try {
      const call = currentToolCall(name, args)
      const entry = this.entries.get(call.name)
      if (!entry) throw new Error(removedTool(name) ?? 'Unknown or unavailable Ramu tool. Search again.')
      return await this.run(call.name, entry.handler, entry.schema.parse(call.args), extra)
    } catch (error) {
      return refused(error)
    }
  }
  private async run(name: string, handler: Entry['handler'], args: unknown, extra: unknown): Promise<CallToolResult> {
    const beat = heartbeat(extra as ProgressExtra | undefined)
    try {
      await this.hooks.before?.(name, args, (extra as { signal?: AbortSignal } | undefined)?.signal)
      const result = await handler(args as never, extra as never)
      if (!result.isError) this.hooks.after?.(name, args, result)
      return this.hooks.deliver?.(name, result) ?? result
    } finally {
      clearInterval(beat)
    }
  }
  /** Adds tool_search and tool_invoke; only a deferred catalog needs them, since otherwise every tool is listed. */
  expose() {
    if (!this.deferred) return
    this.target.registerTool(
      'tool_search',
      {
        description:
          'Discover only tools exposed by Ramu. Search names and descriptions with keywords; returns matching argument schemas. Use tool_invoke to call a match. Empty query lists the first tools.',
        inputSchema: { query: toolQuery, limit: toolResultLimit.default(5) },
      },
      ({ query, limit }) => reply(this.search(query, limit)),
    )
    this.target.registerTool(
      'tool_invoke',
      {
        description:
          'Call a Ramu tool found through tool_search. Arguments are validated against its original schema and all original scope checks still apply.',
        inputSchema: { name: z.string().min(1).max(100), arguments: z.record(z.string(), z.unknown()) },
      },
      ({ name, arguments: args }, extra) => this.invoke(name, args, extra),
    )
  }
}
