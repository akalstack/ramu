import type { AgentToolKind } from '../types'
import { KIND_LABEL, KIND_VERB, toolKind } from '@ramu/shared/chat/agentTools'
import { mcpToolWords } from '@ramu/shared/chat/mcpToolWords'
import { toolVerb } from '@ramu/shared/chat/toolStatus'
import { rowSubjectIsCode } from '@ramu/shared/chat/workRow'

/** One call in a group, as the summary needs it; each app fills this from its own rows. */
export interface SummaryTool {
  /** The tool's name as the provider sent it: `Bash`, `Read`, `mcp__server__tool`. */
  name: string
  running: boolean
  /** One of Ramu's own tools, already put in words. */
  ramu?: { key: string; done: string; running: string; subject?: string }
  /** A tool that shows an image: the file's name when it is known. */
  image?: { name?: string }
  /** What the tool does, for one the table does not name. */
  kind?: AgentToolKind
  /** Whether an edit tool wrote a whole file rather than modifying an existing one. */
  write?: boolean
  /** The provider's own title for the call. */
  title?: string
  /** What the call acted on (the command, the file's name, the pattern), named when it is the only call of its tool. */
  subject?: string
  /** Raw tool input when available, used to read a subject if the provider sent JSON. */
  input?: string
  /** How many calls this one stands for, when a summary was made smaller before it was sent (see `compactTools`). */
  count?: number
}

/** A subject short enough to sit beside the group's other parts: its first line, cut at a word near the limit. */
function shortSubject(subject: string | undefined): string | undefined {
  const line = subject?.trim().split('\n')[0]?.trim()
  // A summary that is only the call's JSON input names nothing a person would read.
  if (!line || /^[{[]/.test(line)) return undefined
  if (line.length <= 60) return line
  const cut = line.slice(0, 60)
  const space = cut.lastIndexOf(' ')
  return `${space > 40 ? cut.slice(0, space) : cut}…`
}

type Say = (text: string, values?: Record<string, string | number>) => string

type Category =
  | 'execute'
  | 'edit'
  | 'write'
  | 'notebook'
  | 'read'
  | 'search'
  | 'list'
  | 'fetch'
  | 'websearch'
  | 'delete'
  | 'move'
  | 'think'
  | 'switch_mode'

const CATEGORY_VERBS: Record<Category, [string, string, string]> = {
  execute: ['Ran', 'command', 'commands'],
  edit: ['Edited', 'file', 'files'],
  write: ['Wrote', 'file', 'files'],
  notebook: ['Edited', 'notebook', 'notebooks'],
  read: ['Read', 'file', 'files'],
  search: ['Searched', 'pattern', 'patterns'],
  list: ['Listed', 'pattern', 'patterns'],
  fetch: ['Fetched', 'page', 'pages'],
  websearch: ['Searched the web', '', ''],
  delete: ['Deleted', 'file', 'files'],
  move: ['Moved', 'file', 'files'],
  think: ['Thought', '', ''],
  switch_mode: ['Changed mode', '', ''],
}

const FILE_CATEGORIES = new Set<Category>(['read', 'edit', 'write', 'notebook', 'delete', 'move'])

const FILE_SUBJECT_KEYS = ['file_path', 'filePath', 'path', 'Path', 'notebook_path', 'TargetPath', 'DestinationPath']

const SUBJECT_KEYS: Partial<Record<Category, readonly string[]>> = {
  execute: ['CommandLine', 'command_line', 'commandLine', 'command'],
  read: FILE_SUBJECT_KEYS,
  edit: FILE_SUBJECT_KEYS,
  write: FILE_SUBJECT_KEYS,
  notebook: FILE_SUBJECT_KEYS,
  delete: FILE_SUBJECT_KEYS,
  move: FILE_SUBJECT_KEYS,
  search: ['Query', 'query', 'Pattern', 'pattern', 'SearchPath', 'search_path', 'DirectoryPath', 'path'],
  list: ['Query', 'query', 'Pattern', 'pattern', 'SearchPath', 'search_path', 'DirectoryPath', 'path'],
  fetch: ['Url', 'url', 'URL', 'uri'],
}

const STARTS_WITH_VERB: Partial<Record<Category, RegExp>> = {
  read: /^(?:read|reading|view(?:ed|ing)?)\b/i,
  edit: /^(?:edit(?:ed|ing)?|replac(?:e|ed|ing)|updat(?:e|ed|ing))\b/i,
  write: /^(?:wrot(?:e)?|writ(?:e|ing)|creat(?:e|ed|ing))\b/i,
  notebook: /^(?:edit(?:ed|ing)?)\b/i,
  search: /^(?:search(?:ed|ing)?|found|grep(?:ped|ping)?)\b/i,
  list: /^(?:list(?:ed|ing)?|found)\b/i,
  fetch: /^(?:fetch(?:ed|ing)?|open(?:ed|ing)?|brows(?:e|ed|ing))\b/i,
  delete: /^(?:delet(?:e|ed|ing)|remov(?:e|ed|ing))\b/i,
  move: /^(?:mov(?:e|ed|ing)|renam(?:e|ed|ing))\b/i,
}

const GENERIC_LABELS = new Set([
  ...Object.values(KIND_LABEL).map((label) => label.toLowerCase()),
  'run',
  'execute',
  'write',
  'list',
  'file',
])

function toolCategory(tool: SummaryTool): Category | null {
  const name = tool.name.toLowerCase().replace(/[^a-z]/g, '')
  if (/^(websearch|searchweb)$/.test(name)) return 'websearch'
  if (name === 'notebookedit') return 'notebook'
  if (tool.write || /^(write|writefile|createfile|writetofile)$/.test(name)) return 'write'
  if (/^(glob|list|ls|listfiles|listdir|findbyname)$/.test(name)) return 'list'
  const kind = tool.kind ?? toolKind({ name: tool.name })
  return kind === 'other' ? null : kind
}

function otherToolName(tool: SummaryTool): string {
  if (!/^(?:other|tool)$/i.test(tool.name.trim())) return tool.name
  return /^(?:Running|Run)\s+([\w.-]+)\??$/i.exec(tool.title?.trim() ?? '')?.[1] ?? tool.name
}

function parseObject(raw: string | undefined): Record<string, unknown> | null {
  if (!raw?.trim().startsWith('{')) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const baseName = (value: string) =>
  value
    .replace(/[\\/]+$/, '')
    .split(/[\\/]/)
    .pop() || value

function extractedSubject(tool: SummaryTool, category: Category): string | undefined {
  const trimmed = tool.subject?.trim()
  if (trimmed && !/^[{[]/.test(trimmed)) return tool.subject
  const keys = SUBJECT_KEYS[category]
  if (!keys) return undefined
  for (const source of [parseObject(tool.input), parseObject(tool.subject)]) {
    if (!source) continue
    for (const key of keys) {
      const value = source[key]
      if (typeof value === 'string' && value.trim())
        return FILE_CATEGORIES.has(category) ? baseName(value.trim()) : value.trim()
    }
  }
  return undefined
}

/** A call's title as words to show, or nothing when it only names the tool or repeats its JSON. */
export function cleanTitle(title: string | undefined, toolName: string): string | undefined {
  const line = shortSubject(title)
  if (!line) return undefined
  const lower = line.toLowerCase()
  if (GENERIC_LABELS.has(lower) || lower === toolName.toLowerCase()) return undefined
  // Drop runtime placeholders like "Running run_command" or "Run read_file?" while keeping human descriptions ("Run tests").
  const runMatch = /^(?:Running|Run)\s+([\w.-]+)(\??)$/i.exec(line)
  if (
    runMatch &&
    (Boolean(runMatch[2]) || /[_.-]/.test(runMatch[1]!) || runMatch[1]!.toLowerCase() === toolName.toLowerCase())
  )
    return undefined
  return line
}

function singleCategorySummary(first: SummaryTool, category: Category, verb: string, unit: string, say: Say): string {
  const subject = shortSubject(extractedSubject(first, category))
  const title = cleanTitle(first.title, first.name)
  if (category === 'execute') {
    // A lone call the agent gave a reason for reads as that reason ("Typecheck the phone"), not as the raw command.
    if (title && title !== subject) return title
    if (subject) return `${verb} ${subject}`
  } else {
    if (subject) return `${verb} ${subject}`
    if (title) {
      const stripped = FILE_CATEGORIES.has(category) ? title.replace(/^file\s+/i, '').trim() : title
      if (stripped) return STARTS_WITH_VERB[category]?.test(stripped) ? stripped : `${verb} ${stripped}`
    }
  }
  return say('{verb} {count} {unit}', { verb, count: 1, unit: say(unit) })
}

/** MCP tools arrive as mcp__server__tool (Antigravity: mcp_server_tool); show the tool's own words. */
export const toolLabel = (name: string) => mcpToolWords(name, '').verb

/** The skill a `Skill` call used, from its input, which may have been cut short. */
function usedSkill(tool: Pick<SummaryTool, 'name' | 'subject' | 'input'>): string | undefined {
  if (tool.name !== 'Skill') return undefined
  for (const given of [tool.input, tool.subject]) {
    const text = given?.trim()
    if (!text) continue
    const name = /^[{[]/.test(text) ? /"(?:skill|command)"\s*:\s*"([^"\\]+)"/.exec(text)?.[1] : text
    const plain = name?.trim().replace(/^\//, '')
    if (plain && !/\s/.test(plain)) return plain
  }
  return undefined
}

/** A summary's later part: its first word in lower case, unless it is a name written its own way (GitHub, MCP). */
const laterPart = (text: string) => text.replace(/^\p{Lu}(?=\p{Ll}*(?:\s|$))/u, (letter) => letter.toLowerCase())

/** Calls that read as one part of a summary: of the same Ramu tool, pictures, or of one category or tool. */
function keyOf(tool: SummaryTool): string {
  if (tool.ramu) return `ramu:${tool.ramu.key}`
  if (tool.image) return 'image'
  const category = toolCategory(tool)
  return category ? `cat:${category}` : `tool:${otherToolName(tool)}`
}

/** As much of a subject or title as a summary can show: its first line, which `shortSubject` cuts further. */
const firstLine = (text: string | undefined) => text?.trim().split('\n')[0]?.trim().slice(0, 200) || undefined

/**
 * The calls `summarizeTools` reads, made small enough to send with a summary that stands for many calls: one per part,
 * with how many it counts, naming what it acted on only when it is the part's one call. It reads exactly as `tools`
 * would.
 */
export function compactTools(tools: SummaryTool[]): SummaryTool[] {
  const parts = new Map<string, SummaryTool[]>()
  for (const tool of tools) parts.set(keyOf(tool), [...(parts.get(keyOf(tool)) ?? []), tool])
  return [...parts.values()].map((calls) => {
    const first = calls[0]!
    const category = toolCategory(first)
    const subject =
      calls.length > 1 ? undefined : category ? firstLine(extractedSubject(first, category)) : usedSkill(first)
    const title = calls.length === 1 ? firstLine(first.title) : undefined
    return {
      name: first.name,
      running: calls.some((tool) => tool.running),
      ...(first.ramu
        ? {
            ramu:
              calls.length === 1
                ? first.ramu
                : { key: first.ramu.key, done: first.ramu.done, running: first.ramu.running },
          }
        : {}),
      ...(first.image ? { image: calls.length === 1 ? first.image : {} } : {}),
      ...(first.kind ? { kind: first.kind } : {}),
      ...(first.write ? { write: true } : {}),
      ...(subject ? { subject } : {}),
      ...(title ? { title } : {}),
      ...(calls.length > 1 ? { count: calls.length } : {}),
    }
  })
}

/**
 * One line for a group of tool calls, the same on the desktop and the phone: "Ran pnpm test, read 3 files". Calls of
 * one tool are counted together, in the order each tool first appears, and a kind still running reads in the present.
 * A tool called once names what it acted on, since "Ran 1 command" says nothing the icon does not, or the reason the
 * agent gave for it.
 */
export function summarizeTools(tools: SummaryTool[], say: Say): string {
  const counts = new Map<string, number>()
  for (const tool of tools) counts.set(keyOf(tool), (counts.get(keyOf(tool)) ?? 0) + (tool.count ?? 1))
  return [...counts]
    .map(([key, n]) => {
      const first = tools.find((tool) => keyOf(tool) === key)!
      const running = tools.some((tool) => keyOf(tool) === key && tool.running)
      if (first.ramu)
        return `${say(running ? first.ramu.running : first.ramu.done)}${
          n > 1 ? ` ×${n}` : first.ramu.subject ? ` ${first.ramu.subject}` : ''
        }`
      if (first.image) {
        const subject = n === 1 ? first.image.name : undefined
        return `${say(running ? 'Viewing' : 'Viewed')} ${subject ?? say('{count} images', { count: n })}`
      }
      const category = toolCategory(first)
      if (first.name === 'Skill') {
        if (n > 1) return say(running ? 'Using {0} skills' : 'Used {0} skills', { 0: n })
        const skill = usedSkill(first)
        if (skill) return say(running ? 'Using skill {0}' : 'Used skill {0}', { 0: skill })
        return say(running ? 'Using a skill' : 'Used a skill')
      }
      if (first.name === 'ToolSearch') return say(running ? 'Loading tools' : 'Loaded tools')
      if (!category)
        return say('Used {name}{count}', { name: toolLabel(otherToolName(first)), count: n > 1 ? ` ×${n}` : '' })
      const verbs = CATEGORY_VERBS[category]
      const verb = say(toolVerb(verbs[0], running))
      if (!verbs[1]) return verb
      if (n > 1) return say('{verb} {count} {unit}', { verb, count: n, unit: say(verbs[2]) })
      return singleCategorySummary(first, category, verb, verbs[1], say)
    })
    .map((part, index) => (index ? laterPart(part) : part))
    .join(', ')
}

/** The past-tense verb for a tool the provider names; any other tool takes its kind's verb. */
function toolRowVerb(name: string, kind: AgentToolKind): string {
  const normalized = name.toLowerCase().replace(/[^a-z]/g, '')
  if (/^(bash|shell|execute|execcommand|runcommand|terminal|writestdin)$/.test(normalized)) return 'Ran'
  if (
    /^(edit|multiedit|notebookedit|applypatch|patchedit|patch|filechange|editfile|replacefilecontent|multireplacefilecontent)$/.test(
      normalized,
    )
  )
    return 'Edited'
  if (/^(write|writefile|createfile|writetofile)$/.test(normalized)) return 'Wrote'
  if (/^(read|readfile|openfile|viewfile)$/.test(normalized)) return 'Read'
  if (/^(grep|grepsearch|websearch|searchweb|search|semsearch|find)$/.test(normalized)) return 'Searched'
  if (/^(glob|list|ls|listfiles|listdir|findbyname)$/.test(normalized)) return 'Listed'
  if (/^(webfetch|fetch|openpage|browse|readurlcontent)$/.test(normalized)) return 'Fetched'
  return KIND_VERB[kind]
}

/**
 * The words for a tool the provider gave no title: tool search says what it looked for, a
 * skill its name, and a tool whose summary is
 * just its JSON input shows its name instead. Null leaves the usual "verb + summary".
 */
function fallbackWords(
  tool: { name: string; summary: string },
  running: boolean,
  say: Say,
): { verb: string; subject: string } | null {
  const skill = usedSkill({ name: tool.name, subject: tool.summary })
  if (skill) return { verb: say(running ? 'Using skill' : 'Used skill'), subject: skill }
  if (tool.name === 'ToolSearch') {
    const query = /^"?query"?\s*[:=]\s*"?([^"}]*)/.exec(tool.summary)?.[1] ?? tool.summary
    const picked = /^select:(.+)$/.exec(query.trim())?.[1]
    if (picked)
      return {
        verb: say(running ? 'Loading' : 'Loaded'),
        subject: picked
          .split(',')
          .map((name) => toolLabel(name.trim()))
          .join(', '),
      }
    return {
      verb: say(running ? 'Searching tools' : 'Searched tools'),
      subject: query.trim() ? `“${query.trim()}”` : '',
    }
  }
  if (/^[{[]/.test(tool.summary.trim())) return { verb: say(toolVerb('Used', running)), subject: toolLabel(tool.name) }
  return null
}

/**
 * One tool call's row, the same on the desktop and the phone, for a call that is neither a file tool nor one of Ramu's
 * own: the provider's title alone when it gave one, otherwise a verb (in the present while it runs, as what it could
 * not do once it failed) and what it acted on, as "Searched renew(", "Running pnpm test" or "Couldn’t run pnpm test".
 * `code` marks a subject that is what the machine was given, which the row sets in monospace.
 */
export function toolRowWords(
  tool: { name: string; title?: string; summary: string },
  kind: AgentToolKind,
  running: boolean,
  say: Say,
  failed = false,
): { verb: string; subject: string; code?: boolean; failureSaid?: boolean } {
  const title = tool.title?.trim()
  if (title) return { verb: '', subject: title }
  return (
    fallbackWords(tool, running, say) ?? {
      verb: say(toolVerb(toolRowVerb(tool.name, kind), running, failed)),
      subject: tool.summary,
      ...(failed ? { failureSaid: true } : {}),
      ...(rowSubjectIsCode(tool.name, kind) ? { code: true } : {}),
    }
  )
}

/** `toolRowWords` for a call with no title, as one line; null when the usual "verb + summary" applies. */
export function toolFallbackLine(tool: { name: string; summary: string }, running: boolean, say: Say): string | null {
  const words = fallbackWords(tool, running, say)
  return words ? `${words.verb}${words.subject ? ` ${words.subject}` : ''}` : null
}
