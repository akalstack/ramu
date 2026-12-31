import { currentToolCall, currentToolName } from '@ramu/shared/toolNames'
import type { AgentContent, AgentEvent } from '../types'

type ToolUse = Extract<AgentEvent, { kind: 'tool-use' }>
type CallSource = Pick<ToolUse, 'name' | 'summary'> & { input?: string }
export type RamuToolCall = { name: string; args: Record<string, unknown> }
export type RamuToolIcon =
  'brain' | 'book' | 'search' | 'sparkles' | 'calendar' | 'message' | 'review' | 'terminal' | 'wrench'
export type RamuToolRow = {
  icon: RamuToolIcon
  done: string
  running: string
  subject?: string
  facts: { label: string; value: string }[]
  /** The background command it started, whose output the host keeps after it ends. */
  terminal?: string
}

const KNOWN = new Set([
  'ask_user',
  'request_action',
  'request_secret',
  'question_status',
  'close_question',
  'advisor',
  'set_goal',
  'get_goal',
  'update_goal',
  'tool_search',
  'tool_invoke',
  'tool_guide',
  'memory_search',
  'memory_read',
  'memory_save',
  'memory_update',
  'memory_forget',
  'skill_find',
  'skill_install',
  'skill_create',
  'skill_remove',
  'skill_update',
  'session_recall',
  'session_search',
  'review_reply',
  'review_before_pull_request',
  'change_review_reply',
  'routine_create',
  'routine_update',
  'routine_list',
  'routine_run_now',
  'routine_delete',
  'agent_models',
  'background_terminal_launch',
  'background_terminal_list',
  'background_terminal_inspect',
  'background_terminal_wait',
  'background_terminal_stop',
  'background_wait',
  'terminal_list',
  'terminal_read',
  'artifact_preview',
  'artifact_publish',
  'artifact_show',
  'artifact_read',
  'artifact_get',
  'artifact_records',
  'artifact_published',
  'artifact_run',
  'run_script',
  'browser_cancel_download',
  'browser_click',
  'browser_close',
  'browser_diagnostics',
  'browser_dialog_status',
  'browser_downloads',
  'browser_drag',
  'browser_handle_dialog',
  'browser_hover',
  'browser_list',
  'browser_navigate',
  'browser_open',
  'browser_prepare_download',
  'browser_present',
  'browser_press',
  'browser_profiles',
  'browser_record_start',
  'browser_request_access',
  'browser_pick',
  'browser_resize',
  'browser_save_download',
  'browser_scroll',
  'browser_select',
  'browser_set_appearance',
  'browser_snapshot',
  'browser_status',
  'browser_type',
  'browser_upload',
  'browser_wait',
  'computer_action',
  'computer_click',
  'computer_close',
  'computer_drag',
  'computer_key',
  'computer_observe',
  'computer_open',
  'computer_scroll',
  'computer_select',
  'computer_status',
  'computer_type',
  'draft_review',
  'files_backup',
  'files_trash',
  'files_undo',
  'storage_free',
  'storage_status',
  'scratchpad_list',
  'platform_cli',
  'plugin_install',
  'plugin_search',
  'tool_suggest',
  'repository_add',
  'repository_create',
  'repository_rename',
  'project_start',
  'repository_list',
  'propose_theme',
  'pull_request_comment',
  'pull_request_edit_comment',
  'pull_request_list',
  'pull_request_activity',
  'pull_request_link',
  'pull_request_open',
  'pull_request_unlink',
  'pull_request_merge',
  'pull_request_react',
  'pull_request_reply',
  'pull_request_rerun_checks',
  'pull_request_revert',
  'pull_request_stack',
  'pull_request_stack_merge',
  'pull_request_stack_rebase',
  'pull_request_resolve',
  'pull_request_review',
  'pull_request_reviewers',
  'pull_request_state',
  'pull_request_threads',
  'pull_request_update',
  'pull_request_view',
  'recording_pictures',
  'recording_stop',
  'resources_free',
  'resources_status',
  'problems_list',
  'problem_read',
  'review_drafts',
  'settings_change',
  'settings_find',
  'show_ui',
  'status',
  'test_device_drag',
  'test_device_install',
  'test_device_key',
  'test_device_launch',
  'test_device_list',
  'test_device_logs',
  'test_device_observe',
  'test_device_open',
  'test_device_open_link',
  'test_device_record_start',
  'test_device_rotate',
  'test_device_scroll',
  'test_device_stop',
  'test_device_tap',
  'test_device_type',
  'test_device_wait',
  'delegate',
  'delegate_cancel',
  'project_instructions',
  'thread_board',
  'thread_continue_in_worktree',
  'thread_done',
  'thread_list',
  'thread_message',
  'thread_queue',
  'thread_reopen',
  'thread_start',
  'thread_status',
  'thread_unarchive',
  'thread_update',
])
/** Transcripts keep the names tools had when they ran, so an old name counts as the tool it became. */
const known = (name: string) => KNOWN.has(currentToolName(name))

/** What `thread_queue` did, by its action; without one it lists. */
const QUEUE_DONE: Record<string, string> = {
  steer: 'Steered waiting messages',
  send: 'Sent waiting messages',
  edit: 'Edited a waiting message',
  remove: 'Took back waiting messages',
}

/** Ramu tools whose execution can emit a transcript card or row event that stands in for the call. */
const CARD_EVENTS: Record<string, ReadonlySet<AgentEvent['kind']>> = {
  thread_start: new Set(['threads-started', 'work-split']),
  advisor: new Set(['threads-started']),
  delegate: new Set(['threads-started']),
  show_ui: new Set(['inline-ui']),
  routine_create: new Set(['routine']),
  routine_update: new Set(['routine']),
  ask_user: new Set(['question']),
}

const GOAL_WRITE_TOOLS = new Set(['set_goal', 'update_goal'])
const GOAL_TOOLS = new Set(['set_goal', 'update_goal', 'get_goal'])

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const parse = (text: string | undefined): unknown => {
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined
const clip = (value: string, n = 80) => {
  const one = value.replace(/\s+/g, ' ')
  return one.length > n ? `${one.slice(0, n - 1)}…` : one
}
const quote = (value: string | undefined) => (value ? `“${clip(value)}”` : undefined)

export type UnwrappedMcpCall = {
  server: string
  tool: string
  /** Canonical MCP tool name (`mcp__<server>__<tool>`), matching direct calls. */
  name: string
  args: Record<string, unknown>
  /** Pretty-printed JSON of the unwrapped arguments, or undefined when empty. */
  input?: string
  /** True when unwrapped through Ramu's deferred `tool_invoke` catalog. */
  fromCatalog?: true
}

const SERVER_KEYS = ['ServerName', 'serverName', 'server_name', 'server', 'mcpServer', 'mcp_server'] as const
const TOOL_KEYS = ['ToolName', 'toolName', 'tool_name', 'tool'] as const
const ARGS_KEYS = ['Arguments', 'arguments', 'args', 'Args', 'input', 'Input', 'params', 'Params'] as const
const WRAPPER_KEYS = new Set<string>([...SERVER_KEYS, ...TOOL_KEYS, ...ARGS_KEYS])
const GENERIC_WRAPPER_NAMES = new Set([
  'call_mcp_tool',
  'mcp_call',
  'invoke_mcp_tool',
  'call_tool',
  'tool_call',
  'other',
  'tool',
])
const GENERIC_MCP_TITLE =
  /^(?:(?:Running|Run)\s+)?(?:MCP\s+Tool\s+[\w.-]+|call_mcp_tool|mcp_call|invoke_mcp_tool|tool_invoke)\??$/i

const namesOneOf = (keys: readonly string[]) => new RegExp(`"(?:${keys.join('|')})"\\s*:`)
const NAMES_SERVER = namesOneOf(SERVER_KEYS)
const NAMES_TOOL = namesOneOf(TOOL_KEYS)
/** Whether arguments can be an envelope at all. A look at the text, as most calls are none and can carry a whole file. */
const mayWrap = (args: string | undefined): boolean => !!args && NAMES_SERVER.test(args) && NAMES_TOOL.test(args)

const pickField = (obj: Record<string, unknown>, keys: readonly string[]): unknown => {
  for (const key of keys) if (Object.hasOwn(obj, key) && obj[key] !== undefined) return obj[key]
  return undefined
}
const parseRecord = (value: unknown): Record<string, unknown> =>
  typeof value === 'string' ? record(parse(value)) : record(value)
const formatArgs = (args: Record<string, unknown>): string | undefined => {
  if (!Object.keys(args).length) return undefined
  try {
    return JSON.stringify(args, null, 2)
  } catch {
    return undefined
  }
}

/**
 * The bare tool in an OpenCode name: `ramu_<tool>` for the tools it lists directly, `ramu_tools_<tool>` for the rest,
 * reached through its execute tool.
 */
export const openCodeRamuName = (name: string): string | undefined => /^ramu_(?:tools_)?(.+)$/.exec(name)?.[1]

function directRamuName(tool: Pick<CallSource, 'name' | 'summary'>): string | undefined {
  const claude = /^mcp__ramu__(.+)$/.exec(tool.name)?.[1]
  const opencode = openCodeRamuName(tool.name)
  const antigravity = /^mcp_ramu_(.+)$/.exec(tool.name)?.[1]
  return (
    claude ??
    (opencode && known(opencode) ? opencode : undefined) ??
    (antigravity && known(antigravity) ? antigravity : undefined) ??
    (tool.summary === 'ramu' ? tool.name : undefined)
  )
}

/**
 * Unwraps generic MCP proxy calls (such as Antigravity's `call_mcp_tool` with `{ ServerName, ToolName, Arguments }`)
 * and Ramu's deferred `tool_invoke` wrapper into the real server, tool name, and arguments. Returns null when the call
 * is not wrapped.
 */
export function unwrapMcpCall(tool: CallSource): UnwrappedMcpCall | null {
  const direct = directRamuName(tool)
  const bareInvoke = !direct && tool.name === 'tool_invoke'
  const invokes = direct === 'tool_invoke' || bareInvoke
  // Every view of a transcript asks this of every call in it, several times over.
  if (!invokes && !mayWrap(tool.input) && !mayWrap(tool.summary)) return null
  const raw = record(parse(tool.input) ?? (tool.summary.startsWith('{') ? parse(tool.summary) : undefined))
  const server = text(pickField(raw, SERVER_KEYS))
  const wrappedTool = text(pickField(raw, TOOL_KEYS))
  const keys = Object.keys(raw)
  // Unwrap an outer MCP envelope only when it carries server+tool and no unrelated domain fields (or is a known proxy).
  if (
    server &&
    wrappedTool &&
    (keys.every((key) => WRAPPER_KEYS.has(key)) || GENERIC_WRAPPER_NAMES.has(tool.name.trim().toLowerCase()))
  ) {
    let targetTool = wrappedTool
    let targetArgs = parseRecord(pickField(raw, ARGS_KEYS))
    let fromCatalog: true | undefined
    if (server === 'ramu' && targetTool === 'tool_invoke') {
      const invoked = text(pickField(targetArgs, ['name', 'Name', ...TOOL_KEYS]))
      if (invoked && invoked !== 'tool_invoke') {
        targetTool = invoked
        targetArgs = parseRecord(pickField(targetArgs, ARGS_KEYS))
        fromCatalog = true
      }
    }
    const input = formatArgs(targetArgs)
    return {
      server,
      tool: targetTool,
      name: `mcp__${server}__${targetTool}`,
      args: targetArgs,
      ...(input ? { input } : {}),
      ...(fromCatalog ? { fromCatalog } : {}),
    }
  }

  if (invokes) {
    const invoked = text(pickField(raw, ['name', 'Name', ...TOOL_KEYS]))
    if (invoked && invoked !== 'tool_invoke' && (!bareInvoke || known(invoked))) {
      const targetArgs = parseRecord(pickField(raw, ARGS_KEYS))
      const input = formatArgs(targetArgs)
      return {
        server: 'ramu',
        tool: invoked,
        name: `mcp__ramu__${invoked}`,
        args: targetArgs,
        ...(input ? { input } : {}),
        fromCatalog: true,
      }
    }
  }
  return null
}

/**
 * Normalizes a stored or incoming tool-use event that arrived through a generic MCP or `tool_invoke` wrapper so every
 * transcript view sees the real tool name, icon kind, title, and unwrapped arguments without migrating stored events.
 */
export function normalizeToolUse<
  T extends Pick<ToolUse, 'name' | 'summary'> & Partial<Pick<ToolUse, 'input' | 'title' | 'toolKind'>>,
>(tool: T): T {
  const unwrapped = unwrapMcpCall(tool)
  if (!unwrapped) return tool
  const title = tool.title && !GENERIC_MCP_TITLE.test(tool.title.trim()) ? tool.title : undefined
  const toolKind = tool.toolKind === 'execute' ? 'other' : tool.toolKind
  const next: T = {
    ...tool,
    name: unwrapped.name,
    summary: '',
    input: unwrapped.input,
    title,
    ...(toolKind !== undefined ? { toolKind } : {}),
  }
  if (next.input === undefined) delete next.input
  if (next.title === undefined) delete next.title
  return next
}

/** A call by its tool's current name and inputs; one the tool refused for mixing both keeps what it sent. */
function asNow(name: string, args: Record<string, unknown>): RamuToolCall {
  try {
    const now = currentToolCall(name, args)
    return { name: now.name, args: record(now.args) }
  } catch {
    return { name: currentToolName(name), args }
  }
}

/**
 * Which Ramu tool a call is, however the provider names it: Claude's `mcp__ramu__x`, Codex's `x` on the `ramu` server,
 * OpenCode's `ramu_x`, Antigravity's `mcp_ramu_x`, or wrapped through `call_mcp_tool` / `tool_invoke`.
 */
export function ramuTool(tool: CallSource): RamuToolCall | null {
  const unwrapped = unwrapMcpCall(tool)
  if (unwrapped) {
    if (unwrapped.server !== 'ramu') return null
    // Every tool in the catalog is Ramu's, so the call reads as the tool it ran even before this list names it.
    if (unwrapped.fromCatalog || known(unwrapped.tool)) return asNow(unwrapped.tool, unwrapped.args)
    return null
  }
  const name = directRamuName(tool)
  if (!name || !known(name)) return null
  return asNow(name, record(parse(tool.input) ?? (tool.summary.startsWith('{') ? parse(tool.summary) : undefined)))
}

/** True when the call is one of Ramu's goal tools (`set_goal`, `update_goal`, `get_goal`). */
export const isGoalRamuTool = (tool: CallSource): boolean => {
  const call = ramuTool(tool)
  return !!call && GOAL_TOOLS.has(call.name)
}

/** True when the call can pair with a separate card or goal event in the transcript. */
export const ramuToolMayHaveCard = (tool: CallSource): boolean => {
  const call = ramuTool(tool)
  return !!call && (Object.hasOwn(CARD_EVENTS, call.name) || GOAL_WRITE_TOOLS.has(call.name))
}

/**
 * Pairs Ramu tool calls with the transcript cards or goal events they produced so every call shows once (never hidden
 * with nothing in its place, and never duplicated beside its own card).
 *
 * - `cardCalls`: `toolUseId`s of non-failed calls whose card/row event (`threads-started`, `work-split`, `inline-ui`,
 *   `routine`, `question`) IS visibly rendered in the transcript, so the card itself IS the row.
 * - `pairedGoals`: `goal` events emitted during an open `set_goal`/`update_goal` tool call, so the tool row stands for
 *   that change without a duplicate `GoalNote` splitting consecutive tool work.
 */
export function ramuPairedCalls(events: readonly AgentEvent[]): {
  cardCalls: Set<string>
  pairedGoals: Set<AgentEvent>
} {
  const failed = new Set<string>()
  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'tool-use' && event.status === 'failed') failed.add(event.toolUseId)
    else if (event.kind === 'tool-result' && (event.isError || event.status === 'failed')) failed.add(event.toolUseId)
  }
  const surfaceDeleted = new Map<string, boolean>()
  for (const event of events) {
    if (!event.agentId && event.kind === 'inline-ui')
      surfaceDeleted.set(event.surface.surfaceId, !!event.surface.deleted)
  }
  const openCardCalls: { toolUseId: string; name: string }[] = []
  const openGoalCalls: string[] = []
  const cardCalls = new Set<string>()
  const pairedGoals = new Set<AgentEvent>()

  for (const event of events) {
    if (event.agentId) continue
    if (event.kind === 'tool-use') {
      if (failed.has(event.toolUseId)) continue
      const call = ramuTool(event)
      if (!call) continue
      if (Object.hasOwn(CARD_EVENTS, call.name)) openCardCalls.push({ toolUseId: event.toolUseId, name: call.name })
      else if (GOAL_WRITE_TOOLS.has(call.name)) openGoalCalls.push(event.toolUseId)
    } else if (event.kind === 'tool-result') {
      const cardIndex = openCardCalls.findIndex((entry) => entry.toolUseId === event.toolUseId)
      if (cardIndex >= 0) openCardCalls.splice(cardIndex, 1)
      const goalIndex = openGoalCalls.indexOf(event.toolUseId)
      if (goalIndex >= 0) openGoalCalls.splice(goalIndex, 1)
    } else if (event.kind === 'goal') {
      if (openGoalCalls.length > 0 && event.goal) pairedGoals.add(event)
    } else if (
      event.kind === 'threads-started' ||
      event.kind === 'work-split' ||
      event.kind === 'routine' ||
      event.kind === 'question' ||
      event.kind === 'inline-ui'
    ) {
      if (event.kind === 'inline-ui' && (event.surface.deleted || surfaceDeleted.get(event.surface.surfaceId))) continue
      const match =
        openCardCalls.find((entry) => CARD_EVENTS[entry.name]?.has(event.kind) && !cardCalls.has(entry.toolUseId)) ??
        openCardCalls.find((entry) => CARD_EVENTS[entry.name]?.has(event.kind))
      if (match) cardCalls.add(match.toolUseId)
    }
  }
  return { cardCalls, pairedGoals }
}

/** What a call returned, as its `tool-result` event holds it. */
export type RamuToolResult = { summary: string; content?: AgentContent[]; isError?: boolean }

const MCP_RESULT_KEYS = new Set(['content', 'structuredContent', 'isError', '_meta'])

/** The fields a result returned, and whether the tool refused or failed. */
function outcome(result: RamuToolResult | undefined) {
  // `summary` is cut short for the transcript, so a long result only parses from the whole text in `content`.
  const whole = result?.content?.flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('')
  let data = record(parse(whole) ?? parse(result?.summary))
  let failed = !!result?.isError
  // Codex's summary is the whole MCP result, with the tool's own text inside it.
  if (Array.isArray(data.content) && Object.keys(data).every((key) => MCP_RESULT_KEYS.has(key))) {
    failed ||= data.isError === true
    data = record(parse(text(data.content.map(record).find((item) => item.type === 'text')?.text)))
  }
  return { data, failed }
}

/** Shown on a review chat's tool row when it changed a memory or skill that is normally protected. */
const PROTECTED_AT_YOUR_REQUEST = 'Protected item changed at your request'

/** What a Ramu tool call reads as in the transcript: a verb, its subject and the few facts worth showing, never the raw JSON. */
export function describeRamuTool(call: RamuToolCall, result?: RamuToolResult): RamuToolRow {
  const { args } = call
  const { data, failed } = outcome(result)
  const query = text(args.query)
  const reply = (
    done: string,
    running: string,
    icon: RamuToolIcon,
    subject?: string,
    facts: RamuToolRow['facts'] = [],
  ): RamuToolRow => ({
    icon,
    done,
    running,
    ...(subject ? { subject } : {}),
    // A review chat edit to something protected says so, with the words the user asked in.
    facts: [
      ...(data.protectedChange === true
        ? [
            { label: 'Protected', value: PROTECTED_AT_YOUR_REQUEST },
            { label: 'You asked', value: quote(text(data.userRequest)) ?? '' },
          ]
        : []),
      ...facts,
    ].filter((fact) => fact.value),
  })
  const memory = record(data.memory)
  switch (call.name) {
    case 'memory_search':
      return reply('Searched memory', 'Searching memory', 'brain', quote(query), [
        { label: 'Kind', value: text(args.kind) ?? '' },
        {
          label: 'Repository',
          value: Array.isArray(args.repositories) ? args.repositories.filter((name) => text(name)).join(', ') : '',
        },
      ])
    case 'memory_read':
      return reply('Read memory', 'Reading memory', 'brain', quote(text(data.title)))
    case 'memory_save':
      return reply('Saved memory', 'Saving memory', 'brain', quote(text(args.title) ?? text(memory.title)), [
        { label: 'Kind', value: text(args.kind) ?? '' },
        { label: 'Scope', value: text(args.scope) ?? '' },
        { label: 'Repository', value: text(memory.repository) ?? text(args.repository) ?? '' },
        { label: 'Content', value: text(args.content) ?? '' },
      ])
    case 'memory_update':
      return reply('Updated memory', 'Updating memory', 'brain', quote(text(args.title) ?? text(data.title)), [
        { label: 'Why', value: text(args.reason) ?? '' },
      ])
    case 'memory_forget':
      return reply('Forgot a memory', 'Forgetting a memory', 'brain', quote(text(data.title)), [
        { label: 'Why', value: text(args.reason) ?? '' },
      ])
    case 'skill_find':
      return args.id
        ? reply('Read skill', 'Reading skill', 'sparkles', quote(text(data.name)))
        : args.query
          ? reply('Searched skills', 'Searching skills', 'search', quote(text(args.query)))
          : reply('Listed skills', 'Listing skills', 'sparkles')
    case 'tool_suggest': {
      const tool = args.tool && typeof args.tool === 'object' ? (args.tool as Record<string, unknown>) : {}
      return reply('Suggested a tool', 'Suggesting a tool', 'sparkles', quote(text(tool.name)), [
        { label: 'Why', value: text(args.reason) ?? '' },
      ])
    }
    case 'pull_request_list':
      return reply('Listed pull requests', 'Listing pull requests', 'review')
    case 'pull_request_activity':
      return reply('Read pull request activity', 'Reading pull request activity', 'review', text(args.day))
    case 'plugin_search':
      return reply('Searched plugins', 'Searching plugins', 'search', quote(text(args.query)))
    case 'plugin_install':
      return reply('Asked to install a plugin', 'Asking to install a plugin', 'sparkles', quote(text(args.name)))
    case 'platform_cli':
      return reply(
        'Ran a platform command',
        'Running a platform command',
        'terminal',
        Array.isArray(args.args) ? `${text(args.platform) ?? ''} ${args.args.map(String).join(' ')}`.trim() : undefined,
      )
    case 'pull_request_open':
      return reply('Opened pull request', 'Opening pull request', 'review', quote(text(args.title)))
    case 'thread_list':
      return reply('Listed threads', 'Listing threads', 'message', text(args.repository))
    case 'project_instructions':
      return reply('Changed this project’s instructions', 'Changing this project’s instructions', 'message')
    case 'thread_board':
      return reply('Read the board', 'Reading the board', 'message', text(args.repository))
    case 'thread_unarchive':
      return reply('Restored a thread', 'Restoring a thread', 'message', quote(text(data.title)))
    case 'thread_done':
      return reply(
        data.queued
          ? 'Marks a thread done when its turn ends'
          : data.marking
            ? 'Marks this thread done after this turn'
            : 'Marked a thread done',
        'Marking a thread done',
        'message',
        quote(text(data.title)),
      )
    case 'thread_message':
      return reply('Messaged a thread', 'Messaging a thread', 'message', quote(text(data.title)))
    case 'thread_queue':
      return reply(
        QUEUE_DONE[text(args.action) ?? ''] ?? 'Checked waiting messages',
        'Checking waiting messages',
        'message',
        quote(text(data.title)),
      )
    case 'thread_reopen':
      return reply('Reopened a thread', 'Reopening a thread', 'message', quote(text(data.title)))
    case 'thread_update':
      return args.reportTo
        ? reply('Moved a thread’s reports', 'Moving a thread’s reports', 'message', quote(text(data.title)))
        : args.title && Object.keys(args).every((key) => key === 'title' || key === 'threadId')
          ? reply('Renamed a thread', 'Renaming a thread', 'message', quote(text(data.title)))
          : reply('Updated a thread', 'Updating a thread', 'message', quote(text(data.title)))
    case 'delegate':
      return data.subagent
        ? reply('Handed work to a sub-agent', 'Delegating work', 'sparkles', quote(text(args.title)))
        : reply('Delegated work to a helper', 'Delegating work', 'sparkles', quote(text(data.title ?? args.title)))
    case 'delegate_cancel':
      return reply('Stopped a helper', 'Stopping a helper', 'sparkles')
    case 'pull_request_view':
      return reply('Read pull request', 'Reading pull request', 'review', text(args.pullRequest))
    case 'pull_request_link':
      return args.pullRequest
        ? reply('Linked pull request', 'Linking pull request', 'review', text(args.pullRequest))
        : reply('Listed linked pull requests', 'Listing linked pull requests', 'review')
    case 'pull_request_unlink':
      return reply('Unlinked pull request', 'Unlinking pull request', 'review', text(args.pullRequest))
    case 'pull_request_threads':
      return reply('Read review threads', 'Reading review threads', 'review', text(args.pullRequest))
    case 'pull_request_comment':
      return args.path
        ? reply('Commented on a line', 'Commenting on a line', 'review', quote(text(args.body)))
        : reply('Commented on pull request', 'Commenting on pull request', 'review', quote(text(args.body)))
    case 'pull_request_reply':
      return Array.isArray(args.replies) && args.replies.length > 1
        ? reply('Replied in review threads', 'Replying in review threads', 'review')
        : reply('Replied on pull request', 'Replying on pull request', 'review', quote(text(args.body)))
    case 'pull_request_edit_comment':
      return args.delete === true
        ? reply('Deleted a comment', 'Deleting a comment', 'review')
        : reply('Edited a comment', 'Editing a comment', 'review', quote(text(args.body)))
    case 'pull_request_react':
      return reply('Reacted to a comment', 'Reacting to a comment', 'review')
    case 'pull_request_resolve':
      return reply('Resolved review thread', 'Resolving review thread', 'review')
    case 'pull_request_review':
      return args.verdict === 'withdraw'
        ? reply('Withdrew review', 'Withdrawing review', 'review')
        : reply('Reviewed pull request', 'Reviewing pull request', 'review', quote(text(args.body)))
    case 'pull_request_reviewers':
      return reply('Changed reviewers', 'Changing reviewers', 'review')
    case 'pull_request_update':
      return reply('Updated pull request', 'Updating pull request', 'review')
    case 'pull_request_merge':
      return reply('Asked to merge pull request', 'Asking to merge pull request', 'review')
    case 'pull_request_state':
      return reply('Asked to change pull request state', 'Asking to change pull request state', 'review')
    case 'pull_request_revert':
      return reply('Reverted pull request', 'Reverting pull request', 'review', text(args.pullRequest))
    case 'pull_request_stack':
      return reply('Read pull request stack', 'Reading pull request stack', 'review', text(args.pullRequest))
    case 'pull_request_stack_rebase':
      return reply('Rebased pull request stack', 'Rebasing pull request stack', 'review', text(args.pullRequest))
    case 'pull_request_stack_merge':
      return reply(
        'Started merging pull request stack',
        'Starting to merge pull request stack',
        'review',
        text(args.pullRequest),
      )
    case 'pull_request_rerun_checks':
      return reply('Reran failed checks', 'Rerunning failed checks', 'review')
    case 'review_drafts':
      return reply('Read review drafts', 'Reading review drafts', 'review')
    case 'draft_review':
      return reply('Drafted a review', 'Drafting a review', 'review', quote(text(args.body)))
    case 'files_trash':
      return reply('Moved files to the trash', 'Moving files to the trash', 'wrench', undefined, [
        { label: 'Why', value: text(args.why) ?? '' },
      ])
    case 'files_backup':
      return reply('Backed up files', 'Backing up files', 'wrench', undefined, [
        { label: 'Why', value: text(args.why) ?? '' },
      ])
    case 'files_undo':
      return reply('Undid a chore step', 'Undoing a chore step', 'wrench')
    case 'resources_status':
      return reply('Read resources', 'Reading resources', 'search', text(args.host))
    case 'resources_free': {
      const stopped = Array.isArray(data.stopped) ? data.stopped.length : 0
      return reply(
        'Freed resources',
        'Freeing resources',
        'wrench',
        stopped && text(data.freed) ? `${stopped} · ${text(data.freed)}` : undefined,
      )
    }
    case 'storage_status':
      return reply('Read disk use', 'Reading disk use', 'search')
    case 'scratchpad_list':
      return reply('Read the scratchpad', 'Reading the scratchpad', 'search', text(data.used))
    case 'problems_list':
      return reply('Read the problem log', 'Reading the problem log', 'search')
    case 'problem_read':
      return reply('Read a problem', 'Reading a problem', 'search')
    case 'storage_free':
      return reply('Freed up space', 'Freeing up space', 'wrench', undefined, [
        { label: 'Why', value: text(args.why) ?? '' },
      ])
    case 'skill_install':
      return reply(
        data.cancelled ? 'Cancelled skill installation' : 'Installed skill',
        'Preparing skill installation',
        'sparkles',
        quote(text(data.name) ?? text(args.source)),
      )
    case 'skill_create':
      return reply(
        data.cancelled ? 'Cancelled writing a skill' : 'Wrote skill',
        'Writing a skill',
        'sparkles',
        quote(text(data.name) ?? text(args.name)),
      )
    case 'skill_remove':
      if (args.disable) return reply('Disabled skill', 'Disabling skill', 'sparkles')
      // A review chat archives a learned skill, with its reason; elsewhere the skill is removed.
      if (data.status === 'archived')
        return reply('Archived skill', 'Archiving skill', 'sparkles', quote(text(data.name)), [
          { label: 'Why', value: text(args.reason) ?? '' },
        ])
      return reply(data.removed ? 'Removed skill' : 'Kept skill', 'Removing skill', 'sparkles')
    case 'skill_update':
      return describeSkillUpdate(args, data, reply)
    case 'session_search':
      return reply('Searched previous threads', 'Searching previous threads', 'search', quote(text(args.query)))
    case 'session_recall':
      return reply('Recalled earlier messages', 'Recalling earlier messages', 'book')
    case 'review_reply':
      // Recorded for the person to check and send from the pull request, so nothing was posted yet.
      return reply('Drafted a review reply', 'Drafting a review reply', 'review', undefined, [
        { label: 'Reply', value: text(args.reply) ?? '' },
      ])
    case 'change_review_reply':
      return reply('Replied in review', 'Replying in review', 'review', undefined, [
        { label: 'Reply', value: text(args.reply) ?? text(args.body) ?? text(args.text) ?? text(args.message) ?? '' },
      ])
    case 'routine_list':
      return reply('Listed routines', 'Listing routines', 'calendar')
    case 'routine_run_now':
      return reply('Ran a routine', 'Running a routine', 'calendar')
    case 'routine_delete':
      return reply('Deleted a routine', 'Deleting a routine', 'calendar')
    case 'tool_search':
      return reply('Looked up Ramu tools', 'Looking up Ramu tools', 'search', quote(query))
    case 'thread_start': {
      const asked = Array.isArray(args.threads) ? args.threads.map(record) : []
      const started = Array.isArray(data.started) ? data.started.map(record) : []
      const many = started.length > 1 || asked.length > 1
      const subject = quote(
        text(args.request) ?? text(started[0]?.title) ?? text(asked[0]?.title) ?? text(asked[0]?.subject),
      )
      if (args.suggest === true) return reply('Suggested work', 'Suggesting work', 'message', subject)
      if (data.declined === true)
        return reply(
          many ? 'Did not start threads' : 'Did not start a thread',
          many ? 'Starting threads' : 'Starting a thread',
          'message',
          subject,
        )
      return reply(
        many ? 'Started threads' : 'Started a thread',
        many ? 'Starting threads' : 'Starting a thread',
        'message',
        subject,
      )
    }
    case 'show_ui': {
      const msgs = Array.isArray(args.messages) ? args.messages.map(record) : []
      const shown = Array.isArray(data.shown) ? data.shown.map(record) : []
      const removed =
        (shown.length > 0 && shown.every((entry) => entry.deleted === true)) ||
        (msgs.length > 0 && msgs.every((entry) => 'deleteSurface' in entry || entry.type === 'deleteSurface'))
      return removed
        ? reply('Removed a card', 'Removing a card', 'sparkles')
        : reply('Showed a card', 'Showing a card', 'sparkles')
    }
    case 'ask_user': {
      const questions = Array.isArray(args.questions) ? args.questions.map(record) : []
      const first = text(questions[0]?.question) ?? text(args.dependsOn)
      return reply(
        questions.length > 1 ? 'Asked questions' : 'Asked a question',
        questions.length > 1 ? 'Asking questions' : 'Asking a question',
        'message',
        quote(first),
        [{ label: 'Depends on', value: text(args.dependsOn) ?? '' }],
      )
    }
    case 'request_action':
      return reply('Asked you to do something', 'Asking you to do something', 'message', text(args.task))
    case 'request_secret':
      return reply('Asked for a secret', 'Asking for a secret', 'message', text(args.label))
    case 'question_status': {
      const status = text(data.status) ?? text(record(data.request).status)
      const facts = [{ label: 'Status', value: status ?? '' }]
      return args.wait
        ? reply('Waited for an answer', 'Waiting for an answer', 'message', undefined, facts)
        : reply('Checked a question', 'Checking a question', 'message', undefined, facts)
    }
    case 'close_question':
      return reply('Closed a question', 'Closing a question', 'message', quote(text(args.reason)), [
        { label: 'Why', value: text(args.reason) ?? '' },
      ])
    case 'set_goal':
      return reply('Set a goal', 'Setting a goal', 'sparkles', quote(text(args.objective) ?? text(data.objective)), [
        { label: 'Why', value: text(args.continuationReason) ?? '' },
      ])
    case 'get_goal':
      return reply('Checked the goal', 'Checking the goal', 'sparkles', quote(text(data.objective)), [
        { label: 'Status', value: text(data.status) ?? '' },
      ])
    case 'update_goal': {
      // Only a refusal or an error means the status it asked for did not happen; an unreadable result does not.
      // A failed call's row takes the words for one that has not finished; here those say it as well.
      if (failed) return reply('Goal not updated', 'Goal not updated', 'sparkles')
      const status = data.waiting ? 'waiting' : (text(data.status) ?? text(args.status))
      const reason = text(args.reason) ?? text(data.reason)
      const objective = text(data.objective)
      const facts = [
        { label: 'Status', value: status ?? '' },
        { label: 'Why', value: reason ?? '' },
      ]
      if (status === 'completed')
        return reply('Completed the goal', 'Completing the goal', 'sparkles', quote(objective ?? reason), facts)
      if (status === 'paused')
        return reply('Paused the goal', 'Pausing the goal', 'sparkles', quote(reason ?? objective), facts)
      if (status === 'waiting')
        return reply('Left the goal waiting', 'Updating the goal', 'sparkles', quote(reason ?? objective), facts)
      if (status === 'blocked')
        return reply('Blocked the goal', 'Updating the goal', 'sparkles', quote(reason ?? objective), facts)
      return reply('Updated the goal', 'Updating the goal', 'sparkles', quote(reason) ?? status, facts)
    }
    case 'routine_create':
      return reply(
        'Created a routine',
        'Creating a routine',
        'calendar',
        quote(text(data.name) ?? text(args.name)) ?? text(data.timing),
        [{ label: 'Timing', value: text(data.timing) ?? '' }],
      )
    case 'routine_update': {
      const name = quote(text(data.name) ?? text(record(args.input).name)) ?? text(data.timing)
      const facts = [{ label: 'Timing', value: text(data.timing) ?? '' }]
      if (args.paused === false) return reply('Resumed a routine', 'Resuming a routine', 'calendar', name, facts)
      if (args.paused) return reply('Paused a routine', 'Pausing a routine', 'calendar', name, facts)
      if (args.skipNext) return reply('Skipped next routine run', 'Skipping next routine run', 'calendar', name, facts)
      if (args.done) return reply('Marked a routine done', 'Marking a routine done', 'calendar', name, facts)
      if (args.snoozeUntil) return reply('Snoozed a routine', 'Snoozing a routine', 'calendar', name, facts)
      return reply('Updated a routine', 'Updating a routine', 'calendar', name, facts)
    }
    case 'agent_models':
      return reply('Listed models', 'Listing models', 'search', quote(text(args.query)))
    case 'advisor':
      return reply(
        'Asked the advisor',
        'Asking the advisor',
        'message',
        quote(text(args.focus)) ?? text(data.model) ?? text(args.model),
        [
          { label: 'Model', value: text(data.model) ?? text(args.model) ?? '' },
          { label: 'Focus', value: text(args.focus) ?? '' },
        ],
      )
    case 'background_terminal_launch':
      return {
        ...reply('Started in the background', 'Starting in the background', 'terminal', command(args.command)),
        ...(text(data.id) ? { terminal: text(data.id)! } : {}),
      }
    case 'background_terminal_list':
      return reply('Listed background commands', 'Listing background commands', 'terminal')
    case 'background_terminal_inspect':
      return reply('Checked a background command', 'Checking a background command', 'terminal', command(data.command))
    case 'background_terminal_stop':
      return reply('Stopped a background command', 'Stopping a background command', 'terminal', command(data.command))
    case 'background_terminal_wait':
      return describeWait(args, data, reply)
    case 'background_wait': {
      const matched = Array.isArray(data.matched) ? data.matched.length : undefined
      if (matched === 0)
        return reply('Found no background command to wait on', 'Waiting on a background command', 'terminal')
      return args.waiting === false
        ? reply('Stopped waiting on a background command', 'Stopped waiting on a background command', 'terminal')
        : reply('Waiting on a background command', 'Waiting on a background command', 'terminal')
    }
    case 'terminal_list':
      return reply('Looked at your terminals', 'Looking at your terminals', 'terminal')
    case 'terminal_read':
      return reply('Read your terminal', 'Reading your terminal', 'terminal')
    case 'tool_guide':
      return reply('Read a tool guide', 'Reading a tool guide', 'book', text(args.topic)?.replace('-', ' '))
    case 'artifact_preview':
      return reply('Previewed an artifact', 'Previewing an artifact', 'sparkles', quote(text(args.title)))
    case 'artifact_publish':
      return reply('Published an artifact', 'Publishing an artifact', 'sparkles', quote(text(args.title)), [
        { label: 'Changes', value: text(args.changes) ?? '' },
      ])
    case 'artifact_show':
      return reply('Showed an artifact', 'Showing an artifact', 'sparkles', quote(text(args.title)), [
        { label: 'Changes', value: text(args.changes) ?? '' },
      ])
    case 'artifact_read':
      return args.id
        ? reply('Read an artifact', 'Reading an artifact', 'book', quote(text(record(data.reference).title)))
        : reply('Listed artifact versions', 'Listing artifact versions', 'book')
    case 'artifact_get':
      return args.id
        ? reply('Read an artifact', 'Reading an artifact', 'book', quote(text(record(data.artifact).title)))
        : reply('Listed artifacts', 'Listing artifacts', 'search')
    case 'artifact_records':
      return args.action === 'add'
        ? reply('Added a record', 'Adding a record', 'book', text(args.collection))
        : args.action === 'update'
          ? reply('Updated a record', 'Updating a record', 'book', text(args.collection))
          : reply('Read records', 'Reading records', 'book', text(args.collection))
    case 'artifact_published':
      return reply(
        'Recorded where an artifact is live',
        'Recording where an artifact is live',
        'wrench',
        text(args.url),
      )
    case 'artifact_run':
      return reply('Ran an artifact', 'Running an artifact', 'sparkles', text(args.run) ?? quote(text(args.task)))
    case 'run_script': {
      const made = Object.entries(record(data.calls)).flatMap(([name, n]) =>
        typeof n === 'number' ? [[sharedToolLabel(name), n] as const] : [],
      )
      const total = made.reduce((sum, [, n]) => sum + n, 0)
      const top = made
        .sort((a, b) => b[1] - a[1])
        .slice(0, 2)
        .map(([name, n]) => (n > 1 ? `${name} ×${n}` : name))
        .join(' · ')
      return reply('Ran a script', 'Running a script', 'terminal', top || undefined, [
        ...(total ? [{ label: 'Calls', value: String(total) }] : []),
        ...(text(data.error) ? [{ label: 'Failed', value: clip(text(data.error)!, 160) }] : []),
      ])
    }
    default: {
      const surface = describeSurfaceTool(call.name, args, data)
      if (surface) return reply(surface.done, surface.running, surface.icon, surface.subject, surface.facts)
      return reply('Used', 'Using', 'wrench', call.name.replace(/_/g, ' '))
    }
  }
}

type Reply = (
  done: string,
  running: string,
  icon: RamuToolIcon,
  subject?: string,
  facts?: RamuToolRow['facts'],
) => RamuToolRow

/** skill_update makes one kind of change per call: new text, a fix, an update from its source, a move or a restore. */
function describeSkillUpdate(args: Record<string, unknown>, data: Record<string, unknown>, reply: Reply): RamuToolRow {
  const name = quote(text(data.name) ?? text(args.name))
  const why = [{ label: 'Why', value: text(args.reason) ?? '' }]
  if (args.scope) return reply(data.moved ? 'Moved skill' : 'Kept skill scope', 'Moving skill', 'sparkles')
  if (args.fromSource)
    return reply(
      data.cancelled ? 'Cancelled skill update' : 'Updated skill from source',
      'Checking skill source',
      'sparkles',
      name,
    )
  if (args.fix && !args.id)
    return reply(
      data.status === 'waiting' ? 'Proposed a new skill' : 'Learned skill',
      'Saving a learned skill',
      'sparkles',
      name,
      why,
    )
  if (args.fix)
    return reply(
      data.status === 'waiting' ? 'Proposed a skill fix' : 'Fixed skill',
      'Fixing skill',
      'sparkles',
      name,
      why,
    )
  if (args.revision !== undefined) return reply('Restored skill', 'Restoring skill', 'sparkles', name, why)
  return reply(
    data.cancelled ? 'Kept skill' : data.copiedFrom ? 'Saved skill as your copy' : 'Updated skill',
    'Updating skill',
    'sparkles',
    name,
    why,
  )
}

const SURFACE_TOOLS: Record<string, [done: string, running: string, icon: RamuToolIcon]> = {
  status: ['Checked status', 'Checking status', 'search'],
  tool_invoke: ['Ran a Ramu tool', 'Running a Ramu tool', 'wrench'],
  review_before_pull_request: ['Reviewed changes', 'Reviewing changes', 'review'],
  repository_add: ['Added a repository', 'Adding a repository', 'wrench'],
  project_start: ['Started a project', 'Starting a project', 'wrench'],
  repository_create: ['Created a repository', 'Creating a repository', 'wrench'],
  repository_rename: ['Renamed a repository', 'Renaming a repository', 'wrench'],
  repository_list: ['Listed repositories', 'Listing repositories', 'search'],
  propose_theme: ['Proposed a theme', 'Proposing a theme', 'sparkles'],
  recording_pictures: ['Looked at a recording', 'Looking at a recording', 'search'],
  recording_stop: ['Stopped recording', 'Stopping the recording', 'wrench'],
  settings_find: ['Looked up settings', 'Looking up settings', 'search'],
  settings_change: ['Changed settings', 'Changing settings', 'wrench'],
  thread_continue_in_worktree: ['Moved to a worktree', 'Moving to a worktree', 'wrench'],
  thread_status: ['Checked a thread', 'Checking on a thread', 'search'],
  browser_resize: ['Resized browser', 'Resizing browser', 'wrench'],
  test_device_list: ['Listed test devices', 'Listing test devices', 'search'],
  test_device_open: ['Opened test device', 'Opening test device', 'wrench'],
  test_device_install: ['Installed app on test device', 'Installing app on test device', 'wrench'],
  test_device_launch: ['Launched app on test device', 'Launching app on test device', 'wrench'],
  test_device_open_link: ['Opened link on test device', 'Opening link on test device', 'wrench'],
  test_device_observe: ['Looked at the screen', 'Looking at the screen', 'search'],
  test_device_wait: ['Waited on test device', 'Waiting on test device', 'search'],
  test_device_tap: ['Tapped on test device', 'Tapping on test device', 'wrench'],
  test_device_type: ['Typed on test device', 'Typing on test device', 'wrench'],
  test_device_key: ['Pressed key on test device', 'Pressing key on test device', 'wrench'],
  test_device_scroll: ['Scrolled test device', 'Scrolling test device', 'wrench'],
  test_device_drag: ['Dragged on test device', 'Dragging on test device', 'wrench'],
  test_device_rotate: ['Rotated test device', 'Rotating test device', 'wrench'],
  test_device_logs: ['Read test device logs', 'Reading test device logs', 'book'],
  test_device_record_start: ['Started recording test device', 'Starting recording test device', 'wrench'],
  test_device_stop: ['Stopped test device', 'Stopping test device', 'wrench'],
  browser_status: ['Checked browser status', 'Checking browser status', 'search'],
  browser_open: ['Opened browser tab', 'Opening browser tab', 'wrench'],
  browser_navigate: ['Navigated browser', 'Navigating browser', 'wrench'],
  browser_list: ['Listed browser tabs', 'Listing browser tabs', 'search'],
  browser_snapshot: ['Read the page', 'Reading the page', 'search'],
  browser_pick: ['Got the element you picked', 'Waiting for you to pick an element', 'search'],
  browser_click: ['Clicked in browser', 'Clicking in browser', 'wrench'],
  browser_type: ['Typed in browser', 'Typing in browser', 'wrench'],
  browser_press: ['Pressed key in browser', 'Pressing key in browser', 'wrench'],
  browser_hover: ['Hovered in browser', 'Hovering in browser', 'wrench'],
  browser_drag: ['Dragged in browser', 'Dragging in browser', 'wrench'],
  browser_scroll: ['Scrolled in browser', 'Scrolling in browser', 'wrench'],
  browser_select: ['Selected option in browser', 'Selecting option in browser', 'wrench'],
  browser_wait: ['Waited in browser', 'Waiting in browser', 'wrench'],
  browser_upload: ['Uploaded file in browser', 'Uploading file in browser', 'wrench'],
  browser_close: ['Closed browser tab', 'Closing browser tab', 'wrench'],
  browser_present: ['Showed browser tab', 'Showing browser tab', 'wrench'],
  browser_request_access: ['Requested browser access', 'Requesting browser access', 'message'],
  browser_downloads: ['Listed browser downloads', 'Listing browser downloads', 'search'],
  browser_prepare_download: ['Prepared browser download', 'Preparing browser download', 'wrench'],
  browser_save_download: ['Saved browser download', 'Saving browser download', 'wrench'],
  browser_cancel_download: ['Cancelled browser download', 'Cancelling browser download', 'wrench'],
  browser_dialog_status: ['Checked browser dialog', 'Checking browser dialog', 'search'],
  browser_handle_dialog: ['Handled browser dialog', 'Handling browser dialog', 'wrench'],
  browser_profiles: ['Listed browser profiles', 'Listing browser profiles', 'search'],
  browser_set_appearance: ['Changed browser appearance', 'Changing browser appearance', 'wrench'],
  browser_record_start: ['Started recording browser', 'Starting recording browser', 'wrench'],
  browser_diagnostics: ['Read browser diagnostics', 'Reading browser diagnostics', 'book'],
  computer_status: ['Checked computer status', 'Checking computer status', 'search'],
  computer_open: ['Opened computer screen', 'Opening computer screen', 'wrench'],
  computer_observe: ['Looked at the screen', 'Looking at the screen', 'search'],
  computer_click: ['Clicked on computer', 'Clicking on computer', 'wrench'],
  computer_type: ['Typed on computer', 'Typing on computer', 'wrench'],
  computer_key: ['Pressed key on computer', 'Pressing key on computer', 'wrench'],
  computer_scroll: ['Scrolled on computer', 'Scrolling on computer', 'wrench'],
  computer_drag: ['Dragged on computer', 'Dragging on computer', 'wrench'],
  computer_action: ['Used a control on computer', 'Using a control on computer', 'wrench'],
  computer_select: ['Selected text on computer', 'Selecting text on computer', 'wrench'],
  computer_close: ['Closed computer control', 'Closing computer control', 'wrench'],
}

/** What a read says when the agent asked for a picture with it. */
const LOOKED: Partial<typeof SURFACE_TOOLS> = {
  browser_snapshot: ['Looked at the page', 'Looking at the page', 'search'],
}

function describeSurfaceTool(
  name: string,
  args: Record<string, unknown>,
  data: Record<string, unknown>,
): { done: string; running: string; icon: RamuToolIcon; subject?: string; facts?: RamuToolRow['facts'] } | null {
  const entry = SURFACE_TOOLS[name]
  if (!entry) return null
  // A read that also took a picture is one that looked.
  const [done, running, icon] = ((args.picture === true || args.save === true) && LOOKED[name]) || entry
  // An app is named, and read unless its picture came with it.
  if ((name === 'computer_observe' || name === 'test_device_observe') && text(data.app)) {
    const seen = data.picture === true
    return {
      done: seen ? 'Looked at' : 'Read',
      running: seen ? 'Looking at' : 'Reading',
      icon,
      subject: text(data.app),
    }
  }
  const subject =
    text(args.url) ??
    text(args.bundleId) ??
    text(args.app) ??
    text(args.deviceId) ??
    text(args.platform) ??
    text(args.key) ??
    text(args.orientation) ??
    text(data.url) ??
    quote(text(args.text))
  const facts: RamuToolRow['facts'] = [
    { label: 'Platform', value: text(args.platform) ?? '' },
    { label: 'Path', value: text(args.path) ?? '' },
  ]
  return { done, running, icon, ...(subject ? { subject } : {}), facts }
}

/** A MCP connector tool's provider-safe name (`linear-1a2b3c__get_issue`) as a person reads it: `linear: get_issue`. */
const sharedToolLabel = (name: string) =>
  name.replace(/^(?:mcp__)?shared_mcp(?:__|\.|_)/, '').replace(/^(.+?)-[0-9a-f]{6}__/, '$1: ')

const command = (value: unknown) => {
  const line = text(value)
  return line ? clip(line, 60) : undefined
}

const seconds = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))}s` : `${Math.round(ms / 60_000)}m`)

/** A wait reads as what came of it: the text it saw, how the command ended, or that it stopped waiting. */
function describeWait(args: Record<string, unknown>, data: Record<string, unknown>, reply: Reply): RamuToolRow {
  const expected = Array.isArray(args.outputIncludes) ? args.outputIncludes.map(String).filter(Boolean) : []
  const commands = Array.isArray(data.commands) ? data.commands.map(record) : []
  const failed = commands.find((entry) => entry.state === 'failed')
  const first = failed ?? commands[0]
  const subject =
    commands.length > 1 ? commands.map((entry) => command(entry.command)).join(', ') : command(first?.command)
  const waited = typeof data.waitedMs === 'number' ? seconds(data.waitedMs) : ''
  const matched = record(data.matched)
  const exit = typeof first?.exitCode === 'number' ? String(first.exitCode) : ''
  const running = expected.length ? 'Waiting for output' : 'Waiting for a background command'
  const facts = [
    { label: 'Waiting for', value: expected.map((entry) => `“${clip(entry, 40)}”`).join(', ') },
    { label: 'Waited', value: waited },
  ]
  switch (data.reason) {
    case 'matched':
      return reply('Saw', running, 'terminal', quote(text(matched.text)), [
        { label: 'Command', value: subject ?? '' },
        ...facts.slice(1),
      ])
    case 'exited':
      return failed
        ? reply('Background command failed', running, 'terminal', subject, [
            ...facts,
            { label: 'Exit code', value: exit },
          ])
        : reply('Background command finished', running, 'terminal', subject, [
            ...facts,
            { label: 'Exit code', value: exit },
          ])
    case 'quiet':
      return reply('Background command stopped printing', running, 'terminal', subject, facts)
    case 'timeout':
      return reply('Stopped waiting', running, 'terminal', subject, facts)
    default:
      return reply('Waited for a background command', running, 'terminal', undefined, facts.slice(0, 1))
  }
}
