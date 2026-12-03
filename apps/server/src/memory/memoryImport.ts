import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { parse } from 'yaml'
import { cleanLabel } from '@ramu/shared/text'
import type {
  ImportableSkill,
  SkillImportTool,
  MemoryImportNote,
  MemoryImportPreview,
  MemoryImportSource,
  MemoryImportTool,
  MemoryKind,
  Project,
} from '@ramu/shared/types'
import { MEMORY_KINDS } from '@ramu/shared/types'
import { containsSecret } from './secrets'
import { skillMetadata } from './skillFiles'

// Reads what other memory tools keep on this host. Nothing here writes: their files and databases are only read, and
// what is found is saved by `MemoryService.importNotes` once the person has chosen from it.

/** The most notes one review lists and one import saves, newest first where the tool says when. */
export const MAX_IMPORT_NOTES = 500
const MAX_FILES = 2_000
const MAX_FILE_BYTES = 5 * 1024 * 1024
const MAX_CONTENT = 4_000
const MAX_TITLE = 160

/** A note as its tool holds it. `group` is the tool's name for the project it is about. */
interface Found {
  title: string
  content: string
  kind: MemoryKind
  tags?: string[]
  group?: string | null
  /** The folder of the project it is about, when the tool says exactly; matched to a project here before its name. */
  root?: string
}

type Env = Record<string, string | undefined>

const expandHome = (path: string, home: string) => (/^~(?=$|[\\/])/.test(path) ? join(home, path.slice(1)) : path)

/** Where each tool keeps its data unless it was told otherwise. */
function places(env: Env, home: string, platform: NodeJS.Platform) {
  const at = (value: string | undefined, fallback: string) =>
    value?.trim() ? resolve(expandHome(value.trim(), home)) : fallback
  const openclaw =
    env.OPENCLAW_PROFILE && env.OPENCLAW_PROFILE !== 'default' ? `.openclaw-${env.OPENCLAW_PROFILE}` : '.openclaw'
  const openclawState = at(env.OPENCLAW_STATE_DIR, join(home, openclaw))
  return {
    hermes: at(
      env.HERMES_HOME,
      platform === 'win32' ? join(env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'), 'hermes') : join(home, '.hermes'),
    ),
    openclaw: at(env.OPENCLAW_WORKSPACE_DIR, join(openclawState, 'workspace')),
    openclawState,
    'claude-mem': join(at(env.CLAUDE_MEM_DATA_DIR, join(home, '.claude-mem')), 'claude-mem.db'),
    engram: join(at(env.ENGRAM_DATA_DIR, join(home, '.engram')), 'engram.db'),
    'basic-memory': at(env.BASIC_MEMORY_HOME, join(home, 'basic-memory')),
    'claude-code': at(env.CLAUDE_CONFIG_DIR, join(home, '.claude')),
    codex: at(env.CODEX_HOME, join(home, '.codex')),
    gemini: join(home, '.gemini'),
    opencode: join(at(env.XDG_CONFIG_HOME, join(home, '.config')), 'opencode'),
    cursor: join(home, '.cursor'),
    // The Cursor app keeps its User Rules in its settings database.
    cursorState: join(
      platform === 'darwin'
        ? join(home, 'Library', 'Application Support')
        : platform === 'win32'
          ? (env.APPDATA ?? join(home, 'AppData', 'Roaming'))
          : at(env.XDG_CONFIG_HOME, join(home, '.config')),
      'Cursor',
      'User',
      'globalStorage',
      'state.vscdb',
    ),
    windsurf: join(home, '.codeium', 'windsurf', 'memories'),
    agents: join(home, '.agents'),
  }
}

/** The folders in `dir`, a link to a folder included: agents often link one skill into several of their folders. */
const folders = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true }).filter((entry) => {
      if (entry.name === '.git') return false
      if (entry.isDirectory()) return true
      if (!entry.isSymbolicLink()) return false
      try {
        return statSync(join(dir, entry.name)).isDirectory()
      } catch {
        return false
      }
    })
  } catch {
    return []
  }
}

/** Hermes's own home and each of its profiles, which keep memories and skills of their own. */
const hermesHomes = (root: string) => [
  root,
  ...folders(join(root, 'profiles')).map((entry) => join(root, 'profiles', entry.name)),
]

/** Codex's own instructions for every project, with the override it reads instead when there is one. */
const CODEX_FILES = ['AGENTS.override.md', 'AGENTS.md']

const hasMarkdown = (dir: string) => {
  try {
    return readdirSync(dir).some((name) => /\.md$/i.test(name))
  } catch {
    return false
  }
}

/**
 * Claude Code's automatic memory: one Markdown file per note in each project's `memory` folder, beside the `MEMORY.md`
 * index that only lists them.
 */
function claudeMemoryFiles(root: string): { project: string; path: string }[] {
  return folders(join(root, 'projects')).flatMap((entry) => {
    const dir = join(root, 'projects', entry.name, 'memory')
    try {
      return readdirSync(dir)
        .filter((name) => /\.md$/i.test(name) && name !== 'MEMORY.md')
        .slice(0, MAX_FILES)
        .map((name) => ({ project: entry.name, path: join(dir, name) }))
    } catch {
      return []
    }
  })
}

/** The Cursor app's User Rules, read-only from its settings database; empty when it has none or cannot be read. */
function cursorRules(path: string): string {
  if (!existsSync(path)) return ''
  try {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      const row = db.prepare("SELECT value FROM ItemTable WHERE key = 'aicontext.personalContext'").get() as
        { value?: unknown } | undefined
      const value = row?.value
      const text = typeof value === 'string' ? value : value instanceof Uint8Array ? Buffer.from(value).toString() : ''
      return text.trim()
    } finally {
      db.close()
    }
  } catch {
    // Locked by a running Cursor or a newer layout: nothing to offer.
    return ''
  }
}

/** The tools whose memories are on this host. */
export function importSources(
  env: Env = process.env,
  home = homedir(),
  platform: NodeJS.Platform = process.platform,
): MemoryImportSource[] {
  const at = places(env, home, platform)
  const sources: MemoryImportSource[] = []
  const add = (tool: MemoryImportTool, path: string, held = existsSync(path)) => {
    if (held) sources.push({ tool, path })
  }
  add(
    'hermes',
    at.hermes,
    hermesHomes(at.hermes).some((dir) => existsSync(join(dir, 'memories'))),
  )
  add(
    'openclaw',
    at.openclaw,
    ['MEMORY.md', 'USER.md'].some((name) => existsSync(join(at.openclaw, name))),
  )
  add(
    'claude-code',
    at['claude-code'],
    existsSync(join(at['claude-code'], 'CLAUDE.md')) || claudeMemoryFiles(at['claude-code']).length > 0,
  )
  add(
    'codex',
    at.codex,
    CODEX_FILES.some((name) => existsSync(join(at.codex, name))) || hasMarkdown(join(at.codex, 'memories')),
  )
  add('gemini', at.gemini, existsSync(join(at.gemini, 'GEMINI.md')))
  add('opencode', at.opencode, existsSync(join(at.opencode, 'AGENTS.md')))
  add('cursor', at.cursorState, cursorRules(at.cursorState) !== '')
  add('windsurf', at.windsurf, existsSync(join(at.windsurf, 'global_rules.md')))
  add('claude-mem', at['claude-mem'])
  add('engram', at.engram)
  add('basic-memory', at['basic-memory'])
  return sources
}

function readText(path: string): string {
  const stat = statSync(path)
  if (!stat.isFile()) throw new Error(`${basename(path)} is not a file.`)
  if (stat.size > MAX_FILE_BYTES) throw new Error(`${basename(path)} is larger than 5 MB.`)
  return readFileSync(path, 'utf8').replace(/^\uFEFF/, '')
}
const readIfThere = (path: string) => (existsSync(path) ? readText(path) : '')

/** A note's title when its tool gives it none: its first line, without Markdown marks. */
function firstLine(text: string): string {
  const line = text.split('\n').find((part) => part.trim()) ?? ''
  const plain = cleanLabel(line.replace(/^[\s>#*+-]+/, '').replace(/[*_`]/g, ''))
  return plain.length > 100 ? `${plain.slice(0, 99).trimEnd()}…` : plain
}

/** Text in parts a note can hold, cut between paragraphs or lines where there are any. */
function parts(text: string): string[] {
  const out: string[] = []
  let rest = text.trim()
  while (rest.length > MAX_CONTENT) {
    const head = rest.slice(0, MAX_CONTENT)
    const cut = [head.lastIndexOf('\n\n'), head.lastIndexOf('\n'), head.lastIndexOf(' ')].find(
      (at) => at > MAX_CONTENT / 2,
    )
    // Never between the halves of one character.
    const end = cut ?? (/[\uD800-\uDBFF]$/.test(head) ? MAX_CONTENT - 1 : MAX_CONTENT)
    out.push(rest.slice(0, end).trim())
    rest = rest.slice(end).trim()
  }
  if (rest) out.push(rest)
  return out
}

/** Hermes joins its entries with this, so one entry can span lines. */
const hermesEntries = (text: string, kind: MemoryKind): Found[] =>
  text
    .replace(/\r\n/g, '\n')
    .split('\n§\n')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((content) => ({ title: firstLine(content), content, kind }))

function readHermes(root: string): Found[] {
  return hermesHomes(root).flatMap((dir) => [
    ...hermesEntries(readIfThere(join(dir, 'memories', 'USER.md')), 'user'),
    ...hermesEntries(readIfThere(join(dir, 'memories', 'MEMORY.md')), 'reference'),
  ])
}

/** YAML frontmatter and the text after it; frontmatter that cannot be read is left out. */
function frontmatter(markdown: string): { meta: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(markdown)
  if (!match) return { meta: {}, body: markdown }
  try {
    const meta: unknown = parse(match[1]!, { maxAliasCount: 0 })
    return { meta: meta && typeof meta === 'object' ? (meta as Record<string, unknown>) : {}, body: match[2]! }
  } catch {
    return { meta: {}, body: match[2]! }
  }
}

/** One note per heading that has text of its own. Headings inside a code block are text. */
function markdownSections(markdown: string, kind: MemoryKind): Found[] {
  const notes: Found[] = []
  let title = ''
  let lines: string[] = []
  let fence = ''
  const flush = () => {
    const content = lines.join('\n').trim()
    if (content) notes.push({ title: title || firstLine(content), content, kind })
    lines = []
  }
  for (const line of frontmatter(markdown).body.split(/\r?\n/)) {
    const mark = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (mark && !fence) fence = mark
    else if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = ''
    const heading = fence || mark ? null : /^#{1,6}\s+(.+?)\s*#*$/.exec(line)
    if (heading) {
      flush()
      title = cleanLabel(heading[1]!.replace(/[*_`]/g, ''))
    } else lines.push(line)
  }
  flush()
  return notes
}

function readOpenClaw(dir: string): Found[] {
  // Its daily notes (memory/YYYY-MM-DD.md) are working logs, which MEMORY.md is the kept part of.
  return [
    ...markdownSections(readIfThere(join(dir, 'USER.md')), 'user'),
    ...markdownSections(readIfThere(join(dir, 'MEMORY.md')), 'reference'),
  ]
}

/** A folder of Markdown notes, such as a basic-memory project or a notes vault: one note per file, newest first. */
function readNotesFolder(root: string): Found[] {
  const files: { path: string; at: number }[] = []
  const walk = (dir: string, depth: number) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      // Links are not followed, so the notes read are the ones in the folder chosen.
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.isSymbolicLink()) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < 12) walk(path, depth + 1)
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        if (files.length >= MAX_FILES)
          throw new Error(`This folder has more than ${MAX_FILES} notes. Choose one inside it.`)
        const stat = lstatSync(path)
        if (stat.size <= MAX_FILE_BYTES) files.push({ path, at: stat.mtimeMs })
      }
    }
  }
  walk(root, 0)
  return files
    .sort((a, b) => b.at - a.at)
    .flatMap(({ path }) => {
      const { meta, body } = frontmatter(readText(path))
      const title = typeof meta.title === 'string' && meta.title.trim() ? meta.title : basename(path, extname(path))
      const tags = Array.isArray(meta.tags) ? meta.tags.filter((tag) => typeof tag === 'string') : []
      // Its first heading usually repeats the title.
      const content = body
        .trim()
        .replace(/^#\s+(.+)\r?\n+/, (line, heading: string) => (heading.trim() === title ? '' : line))
      return content.trim() ? [{ title, content, kind: 'reference' as const, tags }] : []
    })
}

type Cells = Record<string, unknown>
const cell = (row: Cells, name: string) => (typeof row[name] === 'string' ? (row[name] as string).trim() : '')

/** A column holding a JSON list of words; older rows may hold plain text. */
function list(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value)
    if (Array.isArray(parsed)) return parsed.filter((entry) => typeof entry === 'string' && entry.trim())
  } catch {
    // Not a list: kept as the text it is.
  }
  return value ? [value] : []
}

/** claude-mem's and Engram's databases, told apart by their columns, which also differ between versions of each. */
function readDatabase(path: string): Found[] {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const columns = new Set(
      db
        .prepare('PRAGMA table_info(observations)')
        .all()
        .map((row) => String(row.name)),
    )
    const rows = (where: string[]) =>
      db
        .prepare(
          `SELECT * FROM observations ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ${MAX_FILES}`,
        )
        .all() as Cells[]
    if (columns.has('content') && columns.has('scope'))
      return rows(
        ['deleted_at', 'superseded_by_sync_id']
          .filter((name) => columns.has(name))
          .map((name) => `(${name} IS NULL OR ${name} = '')`),
      ).map((row) => {
        const personal = cell(row, 'scope') === 'personal'
        return {
          title: cell(row, 'title') || firstLine(cell(row, 'content')),
          content: cell(row, 'content'),
          kind: personal ? 'user' : 'project',
          tags: [cell(row, 'type')],
          group: personal ? null : cell(row, 'project') || null,
        }
      })
    if (columns.has('project') && columns.has('text'))
      return rows([]).map((row) => {
        const facts = list(cell(row, 'facts')).map((fact) => `- ${fact}`)
        const content = [cell(row, 'narrative') || cell(row, 'text') || cell(row, 'subtitle'), facts.join('\n')]
          .filter(Boolean)
          .join('\n\n')
        return {
          title: cell(row, 'title') || firstLine(content),
          content,
          kind: 'project',
          tags: [cell(row, 'type'), ...list(cell(row, 'concepts'))],
          group: cell(row, 'project') || null,
        }
      })
    throw new Error('This database is not one Ramu can read. It reads those of claude-mem and Engram.')
  } finally {
    db.close()
  }
}

/** The MCP memory server's graph: one note per entity, with how it relates to others. */
function graphNotes(records: Cells[]): Found[] {
  const relations = new Map<string, string[]>()
  for (const record of records) {
    if (record.type !== 'relation') continue
    const from = cell(record, 'from')
    const line = `- ${from} ${cell(record, 'relationType')} ${cell(record, 'to')}`
    relations.set(from, [...(relations.get(from) ?? []), line])
  }
  return records.flatMap((record) => {
    const title = cell(record, 'name')
    if (record.type !== 'entity' || !title) return []
    const observed = Array.isArray(record.observations)
      ? record.observations.filter((entry) => typeof entry === 'string').map((entry) => `- ${entry}`)
      : []
    const content = [...observed, ...(relations.get(title) ?? [])].join('\n')
    return [{ title, content, kind: 'reference' as const, tags: [cell(record, 'entityType')] }]
  })
}

const realPath = (path: string) => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

const isRecord = (value: unknown): value is Cells => !!value && typeof value === 'object' && !Array.isArray(value)

/** A file in Ramu's own format, which the import skill writes for tools Ramu cannot read: `{ "notes": [...] }`. */
const ramuNotes = (entries: unknown[]): Found[] =>
  entries.filter(isRecord).map((entry) => ({
    title: cell(entry, 'title') || firstLine(cell(entry, 'content')),
    content: cell(entry, 'content'),
    kind: MEMORY_KINDS.find((kind) => kind === entry.kind) ?? 'reference',
    tags: Array.isArray(entry.tags) ? entry.tags.filter((tag) => typeof tag === 'string') : [],
    group: cell(entry, 'project') || null,
  }))

function readJson(text: string): Found[] {
  try {
    const whole: unknown = JSON.parse(text)
    if (isRecord(whole) && Array.isArray(whole.notes)) return ramuNotes(whole.notes)
    if (isRecord(whole)) return graphNotes([whole])
  } catch {
    // One record on each line instead.
  }
  const records = text.split('\n').flatMap((line) => {
    try {
      const record: unknown = JSON.parse(line)
      return isRecord(record) ? [record] : []
    } catch {
      return []
    }
  })
  return graphNotes(records)
}

/** A file or folder the person chose, read by what it is. */
function readChosen(path: string): Found[] {
  if (statSync(path).isDirectory()) return readNotesFolder(path)
  const type = extname(path).toLowerCase()
  if (type === '.db' || type === '.sqlite') return readDatabase(path)
  if (type === '.json' || type === '.jsonl') return readJson(readText(path))
  if (type === '.md') return markdownSections(readText(path), 'reference')
  throw new Error('Choose a .md, .json, .jsonl or .db file, or a folder of Markdown notes.')
}

/**
 * The folder Claude Code named a project's memory after: it writes the path with every `/` and `.` as `-`, so the
 * folders that exist on this host decide where the dashes were. Null when they no longer do.
 */
export function claudeProjectFolder(encoded: string, exists: (path: string) => boolean = existsSync): string | null {
  const tokens = encoded.replace(/^-/, '').split('-')
  const walk = (dir: string, at: number): string | null => {
    if (at >= tokens.length) return dir
    // A dot-folder was written as an empty part before its name.
    const dot = tokens[at] === ''
    const start = dot ? at + 1 : at
    for (let end = tokens.length; end > start; end--) {
      const name = `${dot ? '.' : ''}${tokens.slice(start, end).join('-')}`
      for (const candidate of [name, ...(dot ? [] : [name.replace(/-/g, '.')])]) {
        const path = join(dir, candidate)
        if (exists(path)) {
          const found = walk(path, end)
          if (found) return found
        }
      }
    }
    return null
  }
  // A Windows path's drive letter is written the same way; its project is then matched by name only.
  return process.platform === 'win32' ? null : walk('/', 0)
}

/** The instructions an agent reads in every project: one note per heading, as guidance on how to work. */
const instructions = (path: string) => markdownSections(readIfThere(path), 'feedback')

function readClaudeCode(root: string): Found[] {
  const folders = new Map<string, string | null>()
  const memories = claudeMemoryFiles(root).flatMap(({ project, path }) => {
    if (!folders.has(project)) folders.set(project, claudeProjectFolder(project))
    const folder = folders.get(project)!
    const { meta, body } = frontmatter(readText(path))
    const nested = isRecord(meta.metadata) ? meta.metadata : {}
    const type = typeof meta.type === 'string' ? meta.type : typeof nested.type === 'string' ? nested.type : ''
    const name = typeof meta.name === 'string' ? meta.name : basename(path, extname(path))
    const description = typeof meta.description === 'string' ? meta.description.trim() : ''
    const content = body.trim()
    if (!content) return []
    const kind = MEMORY_KINDS.find((entry) => entry === type) ?? 'reference'
    return [
      {
        title: description || name.replace(/[-_]+/g, ' '),
        content,
        kind,
        // Notes about the person hold for every project; the rest are about the project they were saved in.
        // A folder that is gone keeps the last part of its name, which is usually the project's.
        group:
          kind === 'user' ? null : folder ? basename(folder) : project.split('-').filter(Boolean).at(-1) || project,
        ...(kind !== 'user' && folder ? { root: folder } : {}),
      },
    ]
  })
  return [...instructions(join(root, 'CLAUDE.md')), ...memories]
}

function readCodex(root: string): Found[] {
  const own = CODEX_FILES.map((name) => join(root, name)).find((path) => existsSync(path))
  const memories = join(root, 'memories')
  return [...(own ? instructions(own) : []), ...(hasMarkdown(memories) ? readNotesFolder(memories) : [])]
}

/** What Gemini CLI saved with its memory tool, kept under its own heading in GEMINI.md, one fact per line. */
const GEMINI_MEMORIES = /^##\s+Gemini Added Memories\s*$/m

function readGemini(root: string): Found[] {
  const text = readIfThere(join(root, 'GEMINI.md')).replace(/\r\n/g, '\n')
  const at = text.search(GEMINI_MEMORIES)
  if (at < 0) return markdownSections(text, 'feedback')
  const rest = text.slice(at).replace(GEMINI_MEMORIES, '')
  const next = rest.search(/^#{1,2}\s/m)
  const saved = (next < 0 ? rest : rest.slice(0, next))
    .split('\n')
    .map((line) => line.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean)
    .map((content) => ({ title: firstLine(content), content, kind: 'user' as const }))
  return [...markdownSections(text.slice(0, at) + (next < 0 ? '' : rest.slice(next)), 'feedback'), ...saved]
}

const READERS: Record<MemoryImportTool, (path: string) => Found[]> = {
  hermes: readHermes,
  openclaw: readOpenClaw,
  'claude-code': readClaudeCode,
  codex: readCodex,
  gemini: readGemini,
  opencode: (dir) => instructions(join(dir, 'AGENTS.md')),
  cursor: (path) => markdownSections(cursorRules(path), 'feedback'),
  windsurf: (dir) => instructions(join(dir, 'global_rules.md')),
  'claude-mem': readDatabase,
  engram: readDatabase,
  'basic-memory': readNotesFolder,
  file: readChosen,
}

/** The project here that a tool's project name means: its name, another name it goes by, or its folder. */
function projectNamed(name: string, projects: Project[]): string | null {
  const wanted = basename(name.replace(/\\/g, '/')).toLowerCase()
  const found = projects.filter((project) =>
    [project.name, ...(project.aliases ?? []), project.root ? basename(project.root) : ''].some(
      (known) => known.toLowerCase() === wanted,
    ),
  )
  return found.length === 1 ? found[0]!.id : null
}

/** What makes a note the same as one already saved: its words, however they are spaced. */
export const noteKey = (content: string) => content.replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * What a tool holds, ready to choose from. Notes Ramu already has are counted rather than listed, and so are ones that
 * look like they hold a credential, whose text never leaves the host.
 */
export function previewImport(
  source: { tool: MemoryImportTool; path?: string },
  known: ReadonlySet<string>,
  projects: Project[],
  sources: MemoryImportSource[] = importSources(),
): MemoryImportPreview {
  // Only a file the person names is read from a path of theirs; a tool's data is read from where that tool keeps it.
  const path =
    source.tool === 'file'
      ? expandHome(source.path?.trim() ?? '', homedir())
      : sources.find((entry) => entry.tool === source.tool)?.path
  if (!path) throw new Error('Its memories are not on this host.')
  if (!isAbsolute(path)) throw new Error('Enter the full path on this host.')
  if (!existsSync(path)) throw new Error('There is no file or folder at this path.')
  const seen = new Set(known)
  const notes: MemoryImportNote[] = []
  let existing = 0
  let secrets = 0
  let more = 0
  for (const found of READERS[source.tool](path)) {
    const title = cleanLabel(found.title)
    if (!title || !found.content.trim()) continue
    // Checked whole, so cutting it into parts cannot hide a credential.
    if (containsSecret(`${title}\n${found.content}`)) {
      secrets++
      continue
    }
    const pieces = parts(found.content)
    const group = found.group ? cleanLabel(found.group).slice(0, MAX_TITLE) || null : null
    for (const [index, content] of pieces.entries()) {
      const key = noteKey(content)
      if (seen.has(key)) {
        existing++
        continue
      }
      seen.add(key)
      if (notes.length >= MAX_IMPORT_NOTES) {
        more++
        continue
      }
      const suffix = pieces.length > 1 ? ` (${index + 1})` : ''
      notes.push({
        group,
        projectId: found.root
          ? (projects.find((project) => project.root === found.root)?.id ??
            (group ? projectNamed(group, projects) : null))
          : group
            ? projectNamed(group, projects)
            : null,
        kind: found.kind,
        title: `${title.slice(0, MAX_TITLE - suffix.length).trim()}${suffix}`,
        content,
        tags: [...new Set((found.tags ?? []).map((tag) => cleanLabel(tag).slice(0, 40).trim()).filter(Boolean))].slice(
          0,
          12,
        ),
      })
    }
  }
  return { notes, existing, secrets, more }
}

/** Skills that came with Hermes or from its hub, which are not the person's own to bring over. */
function hermesShipped(skills: string): Set<string> {
  const names = new Set<string>()
  for (const line of readIfThere(join(skills, '.bundled_manifest')).split('\n'))
    if (line.trim()) names.add(line.split(':')[0]!.trim())
  try {
    const lock: unknown = JSON.parse(readIfThere(join(skills, '.hub', 'lock.json')) || '{}')
    if (isRecord(lock) && isRecord(lock.installed)) for (const name of Object.keys(lock.installed)) names.add(name)
  } catch {
    // Without a readable record of them, hub skills are offered like any other, and reviewed before they install.
  }
  return names
}

/**
 * Skills a person has in Hermes, OpenClaw and other agents (Claude Code, Codex, Gemini CLI, OpenCode, Cursor and the
 * shared `~/.agents/skills`), each installed through the same review as any skill folder. Folders an agent keeps for
 * its own bundled skills start with a dot and are skipped.
 */
export function importableSkills(
  env: Env = process.env,
  home = homedir(),
  platform: NodeJS.Platform = process.platform,
): ImportableSkill[] {
  const at = places(env, home, platform)
  const found: ImportableSkill[] = []
  const walk = (tool: SkillImportTool, dir: string, shipped: ReadonlySet<string>, depth = 0) => {
    for (const entry of folders(dir)) {
      if (entry.name.startsWith('.') || found.length >= MAX_IMPORT_NOTES) continue
      const path = join(dir, entry.name)
      if (!existsSync(join(path, 'SKILL.md'))) {
        // Hermes keeps skills in category folders.
        if (depth < 3) walk(tool, path, shipped, depth + 1)
        continue
      }
      try {
        const { name, description } = skillMetadata(readText(join(path, 'SKILL.md')))
        if (!shipped.has(name) && !shipped.has(entry.name)) found.push({ tool, name, description, path })
      } catch {
        // Not a skill Ramu can install, so it is not offered.
      }
    }
  }
  for (const dir of hermesHomes(at.hermes)) {
    const skills = join(dir, 'skills')
    walk('hermes', skills, hermesShipped(skills))
  }
  for (const dir of [join(at.openclaw, 'skills'), join(at.openclawState, 'skills')]) walk('openclaw', dir, new Set())
  const others: [SkillImportTool, string][] = [
    ['claude-code', join(at['claude-code'], 'skills')],
    ['codex', join(at.codex, 'skills')],
    ['gemini', join(at.gemini, 'skills')],
    ['opencode', join(at.opencode, 'skills')],
    ['opencode', join(at.opencode, 'skill')],
    ['cursor', join(at.cursor, 'skills')],
    ['agents', join(at.agents, 'skills')],
  ]
  // The same skill linked into several agents' folders is offered once, under the first that has it.
  const seen = new Set(found.map((skill) => realPath(skill.path)))
  for (const [tool, dir] of others) {
    const before = found.length
    walk(tool, dir, new Set())
    const added = found.splice(before).filter((skill) => {
      const real = realPath(skill.path)
      if (seen.has(real)) return false
      seen.add(real)
      return true
    })
    found.push(...added)
  }
  return found
}
