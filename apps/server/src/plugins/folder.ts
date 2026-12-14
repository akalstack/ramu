// Reading a plugin folder: its manifest (Claude Code's `.claude-plugin/plugin.json`, or `plugin.json`), its skills and
// slash commands, its MCP servers and Ramu's own fields. Nothing in the folder runs while it is read; problems are
// collected so `ramu plugin check` can name every one with its file.
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { lstat, readdir, readFile, realpath } from 'node:fs/promises'
import { basename, join, relative } from 'node:path'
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
const UNUSED: Record<string, string> = {
  hooks: 'Hooks',
  'hooks/hooks.json': 'Hooks',
  '.lsp.json': 'Language servers',
  'output-styles': 'Output styles',
  agents: 'Agent definitions',
}

const FILE_LIMIT = 512 * 1024
const TOTAL_LIMIT = 8 * 1024 * 1024
const FILE_COUNT = 400

export interface PluginSkill {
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

/** Reads everything a plugin folder adds. Throws only when there is no manifest to read at all. */
export async function readPluginFolder(dir: string): Promise<PluginContents> {
  const problems: string[] = []
  const manifestPath = MANIFEST_PATHS.map((path) => join(dir, path)).find((path) => existsSync(path))
  if (!manifestPath) throw new Error(`${dir} has no .claude-plugin/plugin.json.`)
  const parsed = pluginManifest.safeParse(await readJson(manifestPath, problems, dir))
  if (!parsed.success)
    throw new Error(
      `${relative(dir, manifestPath)}: ${parsed.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join('.') || 'manifest'} ${issue.message}`)
        .join('; ')}`,
    )
  const manifest = parsed.data
  const ramu = ramuExtension.safeParse(manifest.extensions?.[RAMU_EXTENSION] ?? {})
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
        skills.push(await readSkill(folder, budget))
      } catch (error) {
        problems.push(`skills/${entry.name}: ${(error as Error).message}`)
      }
    }
  const commandsDir = join(dir, 'commands')
  if (existsSync(commandsDir))
    for (const entry of await readdir(commandsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue
      const name = basename(entry.name, '.md')
      if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
        problems.push(`commands/${entry.name}: a command is named in lowercase words joined by dashes.`)
        continue
      }
      if (skills.some((skill) => skill.name === name)) continue
      const markdown = commandSkill(name, await readFile(join(commandsDir, entry.name), 'utf8'))
      skills.push({
        name,
        description: skillMetadata(markdown).description,
        markdown,
        files: { 'SKILL.md': Buffer.from(markdown).toString('base64') },
      })
    }

  const mcpServers: PluginMcpServer[] = []
  const mcpJson = join(dir, '.mcp.json')
  for (const source of [
    existsSync(mcpJson) ? await readJson(mcpJson, problems, dir) : null,
    manifest.mcpServers ? { mcpServers: manifest.mcpServers } : null,
  ]) {
    if (!source) continue
    const read = readMcpServers(source)
    problems.push(...read.problems)
    for (const server of read.servers)
      if (!mcpServers.some((existing) => existing.name === server.name)) mcpServers.push(server)
  }

  const unused = [
    ...new Set(
      Object.entries(UNUSED)
        .filter(([path]) => existsSync(join(dir, path)))
        .map(([, label]) => label),
    ),
  ]
  const changelogPath = join(dir, 'CHANGELOG.md')
  const changelog = existsSync(changelogPath) ? (await readFile(changelogPath, 'utf8')).slice(0, 64_000) : null
  const contents: PluginContents = { dir, manifest, extension, skills, mcpServers, unused, changelog, problems }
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

/** The paths of a plugin skill's programs, in a stable order. */
export const skillScripts = (skill: PluginSkill) =>
  Object.keys(skill.files)
    .filter((path) => path !== 'SKILL.md' && (isSkillScript(path) || skill.executable?.includes(path)))
    .sort()
