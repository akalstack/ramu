// Reading a plugin folder: its manifest (Claude Code's `.claude-plugin/plugin.json`, or `plugin.json`), its skills and
// slash commands, its MCP servers and Ramu's own fields. Nothing in the folder runs while it is read; problems are
// collected so `ramu plugin check` can name every one with its file.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { BUILT_IN_CONNECTORS } from '@ramu/shared/builtInConnectors'
import {
  permissionsOf,
  pluginManifest,
  ramuExtension,
  readMcpServers,
  RAMU_EXTENSION,
  type PluginManifest,
  type PluginMcpServer,
  type PluginPermissions,
  type RamuExtension,
} from '@ramu/shared/plugins'
import { isSkillScript } from '@ramu/shared/skillBundle'
import { skillMetadata } from '../memory/skillFiles'

/** Where a manifest may be, in the order they are read. */
export const MANIFEST_PATHS = ['.claude-plugin/plugin.json', 'plugin.json', '.codex-plugin/plugin.json']
/** Claude Code parts Ramu does not run. Listed on the permission screen as not used, never started. */
const CLAUDE_ONLY: Record<string, string> = {
  hooks: 'Hooks',
  'hooks/hooks.json': 'Hooks',
  '.lsp.json': 'Language servers',
  'output-styles': 'Output styles',
}
const UNUSED: Record<string, string> = { ...CLAUDE_ONLY, agents: 'Agent definitions' }

/** Subagent tools that change things: an agent that lists none of them can run as a read-only helper. */
const WRITING_TOOLS = new Set(['bash', 'write', 'edit', 'multiedit', 'notebookedit'])

/** How a plugin folder that Claude Code installed is read: its name is the one in its id, and Ramu's fields are not used. */
export interface ClaudeReading {
  name: string
}

const FILE_LIMIT = 512 * 1024
const TOTAL_LIMIT = 8 * 1024 * 1024
const FILE_COUNT = 400

export interface PluginSkill {
  /** What Claude Code called it: a skill, a slash command or a subagent. */
  kind?: 'skill' | 'command' | 'agent'
  /** An agent that names its tools and none of them writes runs as a read-only helper. */
  readOnly?: boolean
  name: string
  description: string
  /** The skill's SKILL.md, or the slash command's file turned into one. */
  markdown: string
  /** Every file of the skill by its path in the skill's folder, base64. Ramu never runs them. */
  files: Record<string, string>
  /** Paths of `files` that keep their executable bit. */
  executable?: string[]
  /** The vendor's repository it was fetched from, as `owner/name`; absent for the plugin's own. */
  from?: string
}

export interface PluginContents {
  dir: string
  manifest: PluginManifest
  extension: RamuExtension
  skills: PluginSkill[]
  mcpServers: PluginMcpServer[]
  unused: string[]
  /** Parts only Claude Code runs, for a plugin read as Claude Code's. */
  claudeOnly: string[]
  changelog: string | null
  problems: string[]
}

async function readJson(path: string, problems: string[], root: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as unknown
  } catch (error) {
    problems.push(`${relative(root, path)} is not valid JSON: ${(error as Error).message.slice(0, 200)}`)
    return null
  }
}

/** The files under a folder, by relative path, refusing links and anything too large. */
async function filesIn(
  folder: string,
  budget: { bytes: number; count: number },
): Promise<{ files: Record<string, Buffer>; executable: string[] }> {
  const out: Record<string, Buffer> = {},
    executable: string[] = []
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue
      const path = join(dir, entry.name)
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new Error(`${relative(folder, path)} is a link. Plugins hold plain files only.`)
      if (info.isDirectory()) {
        await walk(path)
        continue
      }
      if (!info.isFile()) continue
      if (info.size > FILE_LIMIT) throw new Error(`${relative(folder, path)} is larger than 512 KB.`)
      budget.bytes -= info.size
      budget.count -= 1
      if (budget.bytes < 0 || budget.count < 0) throw new Error('The plugin is larger than 8 MB or 400 files.')
      const name = relative(folder, path).split('\\').join('/')
      if (info.mode & 0o111) executable.push(name)
      out[name] = await readFile(path)
    }
  }
  await walk(folder)
  return { files: out, executable }
}

/** One skill folder as a plugin brings it. */
async function readSkill(folder: string, budget: { bytes: number; count: number }): Promise<PluginSkill> {
  const { files, executable } = await filesIn(folder, budget)
  const markdown = files['SKILL.md']!.toString('utf8')
  const metadata = skillMetadata(markdown)
  return {
    name: metadata.name,
    description: metadata.description,
    markdown,
    files: Object.fromEntries(Object.entries(files).map(([path, bytes]) => [path, bytes.toString('base64')])),
    executable,
  }
}

/** Skill folders of a fetched repository, refusing one that links outside it. */
export async function readOfficialSkills(dir: string, repo: string, paths: string[]): Promise<PluginSkill[]> {
  const budget = { bytes: TOTAL_LIMIT, count: FILE_COUNT }
  const root = await realpath(dir)
  const skills: PluginSkill[] = []
  for (const path of paths) {
    const folder = await realpath(join(root, path)).catch(() => '')
    if (folder !== join(root, path) || !existsSync(join(folder, 'SKILL.md')))
      throw new Error(`${repo} has no skill folder at ${path}.`)
    skills.push({ ...(await readSkill(folder, budget)), from: repo })
  }
  return skills
}

/** A slash command's Markdown as a skill: Claude Code reads `commands/<name>.md` as `/name`. */
function commandSkill(name: string, text: string): string {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
  const description =
    /^description:\s*(.+)$/m
      .exec(text)?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, '') ?? `/${name}`
  return `---\nname: ${name}\ndescription: ${JSON.stringify(description.slice(0, 300))}\n---\n${body.replaceAll('$ARGUMENTS', 'what the person asked')}`
}

/** The tools a subagent's frontmatter lists, as lower-case names; null when it lists none. */
function agentTools(value: unknown): string[] | null {
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : []
  const names = list.map((tool) => String(tool).trim().toLowerCase().replace(/\(.*$/, '')).filter(Boolean)
  return names.length ? names : null
}

/** A subagent's Markdown as a skill the other providers can run as a helper; null when it has no usable header. */
function agentSkill(name: string, text: string): { markdown: string; readOnly: boolean } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)([\s\S]*)$/.exec(text)
  if (!match) return null
  let header: Record<string, unknown>
  try {
    header = (parseYaml(match[1]!, { maxAliasCount: 0 }) ?? {}) as Record<string, unknown>
  } catch {
    return null
  }
  const description = typeof header.description === 'string' ? header.description.trim() : ''
  if (!description) return null
  const tools = agentTools(header.tools)
  return {
    markdown: `---\nname: ${name}\ndescription: ${JSON.stringify(description.slice(0, 1000))}\n---\n${match[2]!}`,
    readOnly: !!tools && !tools.some((tool) => WRITING_TOOLS.has(tool)),
  }
}

/** The servers file a Claude Code manifest's `mcpServers` names: a path inside the plugin, never outside it. */
async function claudeManifestServers(dir: string, raw: string, notes: string[]): Promise<unknown> {
  const path = resolve(dir, raw)
  const real = isAbsolute(raw) ? '' : await realpath(path).catch(() => '')
  const root = await realpath(dir).catch(() => dir)
  if (!real || relative(root, real).startsWith('..') || isAbsolute(relative(root, real))) {
    notes.push(`MCP servers file ${raw}`)
    return null
  }
  return readJson(path, notes, dir)
}

/** Whether a server can be started without Claude Code: its command, arguments and address use only the plugin's folder. */
const startsWithoutClaude = (server: PluginMcpServer) =>
  ![server.type === 'stdio' ? server.command : server.url, ...(server.type === 'stdio' ? server.args : [])].some(
    (value) => /\$\{(?!CLAUDE_PLUGIN_ROOT\})/.test(value),
  )

/**
 * Reads everything a plugin folder adds. With `claude`, the folder is one Claude Code installed: it may have no
 * manifest, its Ramu fields are ignored, agents become helper skills, and what Ramu cannot map is listed in `unused`
 * (or `claudeOnly`) instead of failing the read.
 * Without `claude`, it throws only when there is no manifest to read at all.
 */
export async function readPluginFolder(dir: string, claude?: ClaudeReading): Promise<PluginContents> {
  const problems: string[] = []
  const skipped: string[] = []
  const manifestPath = MANIFEST_PATHS.map((path) => join(dir, path)).find((path) => existsSync(path))
  if (!manifestPath && !claude) throw new Error(`${dir} has no .claude-plugin/plugin.json.`)
  let manifestMcpPath: string | null = null
  let rawManifest: unknown = manifestPath ? await readJson(manifestPath, claude ? skipped : problems, dir) : null
  if (claude) {
    const own = (rawManifest && typeof rawManifest === 'object' ? rawManifest : {}) as Record<string, unknown>
    // Claude Code's manifest holds more than Ramu reads; keep the fields it understands, bounded.
    manifestMcpPath = typeof own.mcpServers === 'string' ? own.mcpServers : null
    const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined)
    rawManifest = {
      name: claude.name,
      version: text(own.version, 40),
      description: text(own.description, 500),
      author: typeof own.author === 'string' || (own.author && typeof own.author === 'object') ? own.author : undefined,
      homepage: text(own.homepage, 300),
      repository: text(own.repository, 300),
      license: text(own.license, 60),
      mcpServers: own.mcpServers && typeof own.mcpServers === 'object' ? own.mcpServers : undefined,
    }
  }
  const parsed = pluginManifest.safeParse(rawManifest)
  if (!parsed.success)
    throw new Error(
      `${manifestPath ? relative(dir, manifestPath) : 'plugin'}: ${parsed.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join('.') || 'manifest'} ${issue.message}`)
        .join('; ')}`,
    )
  const manifest = parsed.data
  const ramu = ramuExtension.safeParse(claude ? {} : (manifest.extensions?.[RAMU_EXTENSION] ?? {}))
  if (!ramu.success)
    problems.push(
      ...ramu.error.issues
        .slice(0, 10)
        .map((issue) => `extensions.${RAMU_EXTENSION}.${issue.path.join('.')}: ${issue.message}`),
    )
  const extension = ramu.success ? ramu.data : ramuExtension.parse({})

  const budget = { bytes: TOTAL_LIMIT, count: FILE_COUNT }
  const skills: PluginSkill[] = []
  const skillsDir = join(dir, 'skills')
  if (existsSync(skillsDir))
    for (const entry of await readdir(skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const folder = join(skillsDir, entry.name)
      if (!existsSync(join(folder, 'SKILL.md'))) continue
      try {
        skills.push({ ...(await readSkill(folder, budget)), kind: 'skill' })
      } catch (error) {
        ;(claude ? skipped : problems).push(`skills/${entry.name}: ${(error as Error).message}`)
      }
    }
  const commandsDir = join(dir, 'commands')
  if (existsSync(commandsDir))
    for (const entry of await readdir(commandsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const name = basename(entry.name, '.md')
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
        ;(claude ? skipped : problems).push(
          `commands/${entry.name}: a command is named in lowercase words joined by dashes.`,
        )
        continue
      }
      if (skills.some((skill) => skill.name === name)) continue
      const markdown = commandSkill(name, await readFile(join(commandsDir, entry.name), 'utf8'))
      skills.push({
        kind: 'command',
        name,
        description: skillMetadata(markdown).description,
        markdown,
        files: { 'SKILL.md': Buffer.from(markdown).toString('base64') },
      })
    }
  const agentsDir = join(dir, 'agents')
  if (claude && existsSync(agentsDir))
    for (const entry of await readdir(agentsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const name = basename(entry.name, '.md')
      const agent = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)
        ? agentSkill(name, (await readFile(join(agentsDir, entry.name), 'utf8')).slice(0, FILE_LIMIT))
        : null
      if (!agent) skipped.push(`agents/${entry.name}: an agent needs a lowercase-dash name and a description.`)
      else if (!skills.some((skill) => skill.name === name))
        skills.push({
          kind: 'agent',
          name,
          description: skillMetadata(agent.markdown).description,
          markdown: agent.markdown,
          files: { 'SKILL.md': Buffer.from(agent.markdown).toString('base64') },
          ...(agent.readOnly ? { readOnly: true } : {}),
        })
    }

  const mcpServers: PluginMcpServer[] = []
  const mcpJson = join(dir, '.mcp.json')
  for (const source of [
    existsSync(mcpJson) ? await readJson(mcpJson, claude ? skipped : problems, dir) : null,
    manifestMcpPath ? await claudeManifestServers(dir, manifestMcpPath, skipped) : null,
    manifest.mcpServers ? { mcpServers: manifest.mcpServers } : null,
  ]) {
    if (!source) continue
    const read = readMcpServers(source)
    ;(claude ? skipped : problems).push(...read.problems)
    for (const server of read.servers) {
      if (mcpServers.some((existing) => existing.name === server.name)) continue
      // Claude Code fills `${CLAUDE_PLUGIN_DATA}` and `${user_config.*}` itself; elsewhere they would run as written.
      if (claude && !startsWithoutClaude(server))
        skipped.push(`MCP server ${server.name} needs values only Claude Code fills in.`)
      else mcpServers.push(server)
    }
  }

  const paths = (table: Record<string, string>) => [
    ...new Set(
      Object.entries(table)
        .filter(([path]) => existsSync(join(dir, path)))
        .map(([, label]) => label),
    ),
  ]
  const claudeOnly = claude ? paths(CLAUDE_ONLY) : []
  const unused = claude ? [...skipped] : paths(UNUSED)
  const changelogPath = join(dir, 'CHANGELOG.md')
  const changelog = existsSync(changelogPath) ? (await readFile(changelogPath, 'utf8')).slice(0, 64_000) : null
  const contents: PluginContents = {
    dir,
    manifest,
    extension,
    skills,
    mcpServers,
    unused,
    claudeOnly,
    changelog,
    problems,
  }
  problems.push(...consistencyProblems(contents))
  return contents
}

/** Parts that name each other must agree: a CLI's connector exists, a deliver target has a CLI to run, and so on. */
function consistencyProblems(contents: Pick<PluginContents, 'extension' | 'skills' | 'mcpServers'>): string[] {
  const { extension } = contents
  const problems: string[] = []
  const connectors = new Set(extension.connectors.map((connector) => connector.name))
  const skills = new Set(contents.skills.map((skill) => skill.name))
  const known = new Set<string>([...connectors, ...BUILT_IN_CONNECTORS])
  for (const connector of extension.connectors) {
    for (const skill of connector.skills)
      if (!skills.has(skill)) problems.push(`Connector ${connector.name} names skill ${skill}, which skills/ lacks.`)
    if (connector.key.kind === 'sign-in' && !connector.key.signIn)
      problems.push(`Connector ${connector.name}'s key is a sign-in without its signIn addresses.`)
    for (const [name, server] of Object.entries(connector.servers))
      if (!server.url.startsWith('https://'))
        problems.push(`Connector ${connector.name}'s server ${name} is not https.`)
    const envs = new Set([connector.key.env, ...(connector.key.fields ?? []).map((field) => field.env)])
    for (const [name, server] of Object.entries(connector.servers))
      for (const value of Object.values(server.headers ?? {}))
        for (const match of value.matchAll(/\$\{([A-Z][A-Z0-9_]*)\}/g))
          if (!envs.has(match[1]!))
            problems.push(`Connector ${connector.name}'s server ${name} reads \${${match[1]}}, which its key lacks.`)
  }
  if (extension.cli?.connector && !connectors.has(extension.cli.connector))
    problems.push(`The CLI's connector ${extension.cli.connector} is not one of the plugin's connectors.`)
  for (const routine of extension.routines)
    for (const name of routine.connectors)
      if (!known.has(name)) problems.push(`Routine template ${routine.id} needs connector ${name}, which is unknown.`)
  return problems
}

/** What the plugin's contents may do, as the permission screen lists it. */
export const contentsPermissions = (contents: Pick<PluginContents, 'extension' | 'skills' | 'mcpServers'>) =>
  permissionsOf({
    extension: contents.extension,
    skills: contents.skills.map((skill) => {
      const scripts = skillScripts(skill)
      const mark = scripts.length
        ? ` #${createHash('sha256')
            .update(JSON.stringify(scripts.map((path) => [path, skill.files[path]])))
            .digest('hex')
            .slice(0, 8)}`
        : ''
      return `${skill.name}${skill.from ? ` (${skill.from})` : ''}${mark}`
    }),
    mcpServers: contents.mcpServers,
  }) satisfies PluginPermissions

/** How many programs a folder holds, in any place; null when it has links, a repository or too many files. */
export async function programsIn(dir: string): Promise<number | null> {
  let programs = 0,
    files = 0
  const walk = async (folder: string): Promise<boolean> => {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (entry.name === '.git' || !(await walk(path))) return false
        continue
      }
      if (!entry.isFile() || ++files > FILE_COUNT) return false
      if (isSkillScript(relative(dir, path).split('\\').join('/'), (await lstat(path)).mode)) programs++
    }
    return true
  }
  return (await walk(dir)) ? programs : null
}

/** The paths of a plugin skill's programs, in a stable order. */
export const skillScripts = (skill: PluginSkill) =>
  Object.keys(skill.files)
    .filter((path) => path !== 'SKILL.md' && (isSkillScript(path) || skill.executable?.includes(path)))
    .sort()
