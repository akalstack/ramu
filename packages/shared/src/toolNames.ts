/**
 * Agent tools said "project" for a code folder until Ramu called that a repository and kept project for a long
 * conversation. The old names, inputs and values keep working when called (running threads, saved routines, approvals,
 * plugins and older hosts still send them), but no list shows them. An old name never gets a new meaning.
 */
const RENAMED_TOOLS: Readonly<Record<string, string>> = {
  project_list: 'repository_list',
  project_add: 'repository_add',
  project_create: 'repository_create',
  chat_instructions: 'project_instructions',
  conversation_start: 'project_start',
  // Those of `ramu mcp serve`.
  list_projects: 'list_repositories',
}

/** Tools that became one way to call another. They are kept apart from the renamed: the other tool has its own calls. */
const MERGED_TOOLS: Readonly<Record<string, { name: string; args: Fields }>> = {
  browser_screenshot: { name: 'browser_snapshot', args: { picture: true, outline: false } },
}

/** Tools that are gone, with what to do instead: a thread that began before still has them in its list. */
const REMOVED_TOOLS: Readonly<Record<string, string>> = {
  run_script: 'The tool run_script was removed. Call the MCP connector tools directly.',
  thread_board: 'The tool thread_board was removed. Use thread_list.',
}
/** What a call of a removed tool is answered with; undefined for any other. */
export const removedTool = (name: string): string | undefined =>
  Object.hasOwn(REMOVED_TOOLS, name) ? REMOVED_TOOLS[name] : undefined

interface RenamedInput {
  /** Where the input sits: nothing for the call itself, `x` for an object in it, `x[]` for each entry of a list. */
  in?: string
  old: string
  now: string
}
const NAMED: RenamedInput = { old: 'project', now: 'repository' }
/** By the tool's current name. */
const RENAMED_INPUTS: Readonly<Record<string, RenamedInput>> = {
  thread_list: NAMED,
  thread_board: NAMED,
  routine_list: NAMED,
  artifact_show: NAMED,
  start_thread: NAMED,
  thread_start: { in: 'threads[]', ...NAMED },
  card_update: { in: 'parts[]', ...NAMED },
  routine_create: { old: 'projectId', now: 'repositoryId' },
  routine_update: { in: 'input', old: 'projectId', now: 'repositoryId' },
}
/** Tools whose `scope` said "project" for this repository. */
const RENAMED_SCOPES: ReadonlySet<string> = new Set([
  'memory_save',
  'session_search',
  'session_recall',
  'skill_install',
  'skill_create',
  'skill_update',
  'tool_suggest',
])

type Fields = Record<string, unknown>
const isFields = (value: unknown): value is Fields => !!value && typeof value === 'object' && !Array.isArray(value)

/** The name a tool has now, for one an agent, a saved approval or an old transcript may still call by its old name. */
export const currentToolName = (name: string): string => mergedTool(name)?.name ?? renamedTool(name)

const renamedTool = (name: string): string => (Object.hasOwn(RENAMED_TOOLS, name) ? RENAMED_TOOLS[name]! : name)
const mergedTool = (name: string) => (Object.hasOwn(MERGED_TOOLS, name) ? MERGED_TOOLS[name]! : undefined)

/** Applies `rename` where the input sits in a call. */
function atInput(args: Fields, place: string | undefined, rename: (fields: unknown) => unknown): Fields {
  if (!place) return rename(args) as Fields
  const list = place.endsWith('[]')
  const key = list ? place.slice(0, -2) : place
  const value = args[key]
  if (list ? !Array.isArray(value) : !isFields(value)) return args
  return { ...args, [key]: list ? (value as unknown[]).map(rename) : rename(value) }
}

function renameInput(args: Fields, { in: place, old, now }: RenamedInput): Fields {
  return atInput(args, place, (fields) => {
    if (!isFields(fields) || fields[old] === undefined) return fields
    const { [old]: before, ...rest } = fields
    if (rest[now] !== undefined && rest[now] !== before)
      throw new Error(`${now} and ${old} name different repositories. Pass only ${now}; ${old} is its old name.`)
    return { ...rest, [now]: before }
  })
}

/**
 * A call as the tool takes it now. Throws when it gives an input under both its names with different values, since
 * either could be the one meant.
 */
export function currentToolCall(tool: string, input: unknown): { name: string; args: unknown } {
  const merged = mergedTool(tool)
  if (merged) return { name: merged.name, args: { ...(isFields(input) ? input : {}), ...merged.args } }
  const name = renamedTool(tool)
  if (!isFields(input)) return { name, args: input }
  const renamed = Object.hasOwn(RENAMED_INPUTS, name) ? renameInput(input, RENAMED_INPUTS[name]!) : input
  return {
    name,
    args: RENAMED_SCOPES.has(name) && renamed.scope === 'project' ? { ...renamed, scope: 'repository' } : renamed,
  }
}

const OLD_NAMES = new Map(Object.entries(RENAMED_TOOLS).map(([old, now]) => [now, old]))
/** How providers name a tool of Ramu's own server. */
const RAMU_TOOL = /^(mcp__ramu__|mcp_ramu_|ramu_(?:tools_)?)(.+)$/

/**
 * A provider's call of a Ramu tool as it read before the tools were renamed. Approvals are saved by a hash of the call,
 * so one saved for the old name is found again only by asking for both names in that form.
 */
export function savedToolCall(tool: string, input: unknown): { tool: string; input: unknown } {
  const [, prefix, name] = RAMU_TOOL.exec(tool) ?? []
  if (!prefix || !name) return { tool, input }
  const before = (called: string, args: unknown): { name: string; args: unknown } => {
    const now = renamedTool(called)
    const was = OLD_NAMES.get(now) ?? now
    if (!isFields(args)) return { name: was, args }
    const renamed = Object.hasOwn(RENAMED_INPUTS, now) ? RENAMED_INPUTS[now]! : null
    const fields = renamed
      ? atInput(args, renamed.in, (at) => {
          if (!isFields(at) || at[renamed.now] === undefined) return at
          const { [renamed.now]: value, ...rest } = at
          // Named twice with different values, the call is refused, so it must not match a saved approval either.
          return rest[renamed.old] !== undefined && rest[renamed.old] !== value ? at : { ...rest, [renamed.old]: value }
        })
      : args
    return {
      name: was,
      args: RENAMED_SCOPES.has(now) && fields.scope === 'repository' ? { ...fields, scope: 'project' } : fields,
    }
  }
  if (name === 'tool_invoke' && isFields(input) && typeof input.name === 'string') {
    const { name: called, args } = before(input.name, input.arguments)
    return { tool, input: { ...input, name: called, ...(args === undefined ? {} : { arguments: args }) } }
  }
  const { name: called, args } = before(name, input)
  return { tool: `${prefix}${called}`, input: args }
}
