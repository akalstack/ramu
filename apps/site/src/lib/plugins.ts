// getramu.dev/plugins is built from Ramu's plugin index: its `.claude-plugin/marketplace.json` and each plugin's
// manifest, read at build time from the index's main branch on GitHub. RAMU_PLUGINS_INDEX names a local checkout of
// akalstack/ramu-plugins to build from instead, such as a branch that isn't pushed yet. GITHUB_TOKEN, when set, lifts
// GitHub's rate limit on the few API calls (file lists and last commits).
//
// What a page says a plugin adds and may do comes from the same shared code Ramu's permission screen uses, so the site
// and the app never disagree.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  CATEGORY_LABEL,
  categoryOf,
  entryFields,
  entryLocation,
  entryRefusal,
  entryTrust,
  indexEntry,
  latestChanges,
  permissionsOf,
  pluginManifest,
  ramuFields,
  readMcpServers,
  type IndexEntry,
  type PluginCategory,
  type PluginTrust,
} from '../../../../packages/shared/src/plugins.ts'

export const INDEX_REPO = 'akalstack/ramu-plugins'
export const INDEX_URL = `https://github.com/${INDEX_REPO}`

/** One plugin as the listing and its page show it. */
export interface SitePlugin {
  name: string
  title: string
  description: string
  version: string | null
  author: string | null
  license: string | null
  homepage: string | null
  keywords: string[]
  category: PluginCategory
  trust: PluginTrust
  /** Why Ramu won't install it, when it won't. */
  refusal: string | null
  /** Where its files are, to read them. */
  source: string
  /** The newest commit that changed it, as an ISO date. */
  updated: string | null
  /** Whether its manifest was read; without it the page shows only the index's summary. */
  detailed: boolean
  connectors: { label: string; description: string; key: string; keyPage: string | null }[]
  skills: { name: string; description: string }[]
  /** How many skills it adds, known from the index's summary even before its files are read. */
  skillCount: number
  mcpServers: { name: string; detail: string }[]
  cli: { binaries: string[]; npx: string | null } | null
  routines: { name: string; description: string; schedule: string; readOnly: boolean }[]
  deliverTargets: { label: string; envs: string[] }[]
  /** Domains its servers, CLI, sign-ins and checks reach. */
  network: string[]
  /** CLI commands that run without asking. */
  commands: string[]
  /** Keys and sign-ins kept in the host's credential store. */
  secrets: string[]
  /** Project files that suggest it. */
  signals: string[]
  requires: string | null
  /** The newest section of its CHANGELOG.md. */
  changes: string
}

/** A folder of files at one commit: a local checkout, or a GitHub repository at a branch or commit. */
interface Tree {
  /** Every file's path, relative to the tree's root. */
  files(): Promise<string[]>
  text(path: string): Promise<string | null>
  /** The newest commit date that touched a path. */
  updated(path: string): Promise<string | null>
  /** The page that shows a path. */
  view(path: string): string
}

function localTree(root: string): Tree {
  return {
    async files() {
      return (readdirSync(root, { recursive: true }) as string[])
        .filter((path) => !path.split(sep).includes('.git') && statSync(join(root, path)).isFile())
        .map((path) => relative(root, join(root, path)).split(sep).join('/'))
    },
    async text(path) {
      const file = join(root, path)
      return existsSync(file) ? readFileSync(file, 'utf8') : null
    },
    async updated(path) {
      try {
        const args = ['-C', root, 'log', '-1', '--format=%cI', '--', path || '.']
        return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
      } catch {
        return null
      }
    },
    view: (path) => `${INDEX_URL}/tree/main/${path}`,
  }
}

const GITHUB_HEADERS: Record<string, string> = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'getramu.dev',
  ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
}

async function getJson<T>(url: string): Promise<T | null> {
  const response = await fetch(url, { headers: GITHUB_HEADERS })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return (await response.json()) as T
}

function githubTree(repo: string, ref: string): Tree {
  let listing: Promise<string[]> | null = null
  return {
    files() {
      listing ??= getJson<{ tree: { path: string; type: string }[] }>(
        `https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`,
      ).then((answer) => (answer?.tree ?? []).filter((item) => item.type === 'blob').map((item) => item.path))
      return listing
    },
    async text(path) {
      const response = await fetch(`https://raw.githubusercontent.com/${repo}/${ref}/${path}`, {
        headers: { 'User-Agent': 'getramu.dev' },
      })
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`${repo}/${path} answered ${response.status}`)
      return response.text()
    },
    async updated(path) {
      // A missing date only leaves "Updated" off the page.
      try {
        const commits = await getJson<{ commit: { committer: { date: string } } }[]>(
          `https://api.github.com/repos/${repo}/commits?${new URLSearchParams({ sha: ref, per_page: '1', ...(path ? { path } : {}) })}`,
        )
        return commits?.[0]?.commit.committer.date ?? null
      } catch {
        return null
      }
    },
    view: (path) => `https://github.com/${repo}/tree/${ref}/${path}`,
  }
}

/** A tree narrowed to one folder inside it. */
function subtree(tree: Tree, folder: string): Tree {
  const prefix = folder ? `${folder}/` : ''
  return {
    files: async () =>
      (await tree.files()).filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length)),
    text: (path) => tree.text(prefix + path),
    updated: (path) => tree.updated(prefix + path),
    view: (path) => tree.view(prefix + path),
  }
}

const json = (text: string | null): unknown => {
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** A SKILL.md's `description` from its front matter, or its first paragraph. */
function skillDescription(text: string): string {
  const front = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r/g, ''))
  const line = front?.[1]?.split('\n').find((row) => row.startsWith('description:'))
  if (line)
    return line
      .slice('description:'.length)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
  const body = text.replace(/^---\n[\s\S]*?\n---/, '').trim()
  return body.split(/\n\s*\n/).find((part) => !part.startsWith('#')) ?? ''
}

const WEEKDAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
function scheduleText(
  schedule: { kind: 'daily'; time: string } | { kind: 'weekly'; time: string; weekdays: number[] },
) {
  if (schedule.kind === 'daily') return `Every day at ${schedule.time}`
  const days = [...schedule.weekdays].sort()
  if (days.join() === '1,2,3,4,5') return `Weekdays at ${schedule.time}`
  if (days.length === 7) return `Every day at ${schedule.time}`
  return `${days.map((day) => WEEKDAYS[day]).join(', ')} at ${schedule.time}`
}

/** A connector, skill or server's name as words: "fly-cli" reads "Fly CLI", as Ramu's Browse shows it. */
const ACRONYMS = new Set(['cli', 'mcp', 'lsp', 'api', 'sdk', 'ai', 'aws', 'gcp', 'sql', 'ui', 'pr', 'md'])
export const displayName = (name: string) =>
  name
    .split('-')
    .filter(Boolean)
    .map((word, index) =>
      ACRONYMS.has(word) ? word.toUpperCase() : index ? word : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ')

const authorName = (author: IndexEntry['author']) => author?.name || null

/** One index entry with what its manifest says, or with only the index's summary when the files can't be read. */
async function readPlugin(entry: IndexEntry, index: Tree): Promise<SitePlugin> {
  const location = entryLocation(entry.source)
  const fields = entryFields(entry)
  const tree =
    location.kind === 'index'
      ? subtree(index, location.path)
      : location.commit && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+$/.test(location.url)
        ? githubTree(location.url.slice('https://github.com/'.length), location.commit)
        : null
  const base: SitePlugin = {
    name: entry.name,
    title: displayName(entry.name),
    description: entry.description,
    version: entry.version ?? null,
    author: authorName(entry.author),
    license: null,
    homepage: entry.homepage ?? null,
    keywords: entry.keywords,
    category: categoryOf(entry.category),
    trust: entryTrust(entry),
    refusal: entryRefusal(entry),
    source: tree ? tree.view('').replace(/\/$/, '') : location.kind === 'repository' ? location.url : INDEX_URL,
    updated: null,
    detailed: false,
    connectors: (fields.adds.connectors ?? []).map((label) => ({ label, description: '', key: '', keyPage: null })),
    skills: [],
    skillCount: fields.adds.skills ?? 0,
    mcpServers: (fields.adds.mcpServers ?? []).map((name) => ({ name, detail: '' })),
    cli: fields.adds.cli ? { binaries: [fields.adds.cli], npx: null } : null,
    routines: (fields.adds.routines ?? []).map((name) => ({ name, description: '', schedule: '', readOnly: false })),
    deliverTargets: (fields.adds.deliverTargets ?? []).map((label) => ({ label, envs: [] })),
    network: [],
    commands: [],
    secrets: [],
    signals: fields.signals,
    requires: null,
    changes: '',
  }
  if (!tree) return base
  let files: string[]
  try {
    files = await tree.files()
  } catch (reason) {
    console.warn(`plugins: ${entry.name}'s files could not be listed (${String(reason)}); showing the index summary.`)
    return base
  }
  const manifestPath = files.includes('.claude-plugin/plugin.json') ? '.claude-plugin/plugin.json' : 'plugin.json'
  const manifest = pluginManifest.safeParse(json(await tree.text(manifestPath)))
  if (!manifest.success) {
    console.warn(`plugins: ${entry.name} has no readable manifest; showing the index summary.`)
    return base
  }
  let extension
  try {
    extension = ramuFields(manifest.data)
  } catch {
    console.warn(`plugins: ${entry.name}'s Ramu fields don't parse; showing the index summary.`)
    return base
  }
  const skillFolders = files
    .map((path) => /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1])
    .filter((name): name is string => !!name)
  const commandFiles = files
    .map((path) => /^commands\/([^/]+)\.md$/.exec(path)?.[1])
    .filter((name): name is string => !!name)
  const skills = await Promise.all([
    ...skillFolders.map(async (name) => ({
      name,
      description: skillDescription((await tree.text(`skills/${name}/SKILL.md`)) ?? ''),
    })),
    ...commandFiles.map(async (name) => ({
      name,
      description: skillDescription((await tree.text(`commands/${name}.md`)) ?? ''),
    })),
  ])
  const mcpServers = [
    ...readMcpServers(manifest.data.mcpServers ?? {}).servers,
    ...readMcpServers(json(await tree.text('.mcp.json'))).servers,
  ]
  const permissions = permissionsOf({ extension, skills: skills.map((skill) => skill.name), mcpServers })
  return {
    ...base,
    version: manifest.data.version || base.version,
    description: manifest.data.description || base.description,
    author: authorName(manifest.data.author) ?? base.author,
    license: manifest.data.license ?? null,
    homepage: manifest.data.homepage ?? base.homepage,
    category: categoryOf(extension.category ?? entry.category),
    updated: await tree.updated(''),
    detailed: true,
    connectors: extension.connectors.map((connector) => ({
      label: connector.label,
      description: connector.description,
      key: connector.key.kind === 'sign-in' ? `Sign in (${connector.key.label})` : connector.key.label,
      keyPage: connector.key.page ?? null,
    })),
    skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
    skillCount: skills.length,
    mcpServers: permissions.mcpServers.map((line) => {
      const split = line.indexOf(': ')
      return { name: line.slice(0, split), detail: line.slice(split + 2) }
    }),
    cli: extension.cli ? { binaries: extension.cli.binaries, npx: extension.cli.npx ?? null } : null,
    routines: extension.routines.map((routine) => ({
      name: routine.name,
      description: routine.description,
      schedule: scheduleText(routine.schedule),
      readOnly: routine.readOnly,
    })),
    deliverTargets: extension.deliverTargets.map((target) => ({ label: target.label, envs: target.envs })),
    network: permissions.network,
    commands: permissions.commands,
    secrets: permissions.secrets,
    signals: [...new Set([...extension.signals, ...fields.signals])],
    requires: extension.requires?.ramu ?? null,
    changes: latestChanges((await tree.text('CHANGELOG.md')) ?? ''),
  }
}

/** Every plugin in an index folder or repository, in the index's order. */
export async function readIndex(index: Tree): Promise<SitePlugin[]> {
  const marketplace = json(await index.text('.claude-plugin/marketplace.json')) as { plugins?: unknown[] } | null
  if (!marketplace || !Array.isArray(marketplace.plugins))
    throw new Error('The plugin index has no readable .claude-plugin/marketplace.json.')
  const entries = marketplace.plugins.flatMap((raw) => {
    const parsed = indexEntry.safeParse(raw)
    if (!parsed.success) console.warn(`plugins: skipping an index entry that doesn't parse: ${JSON.stringify(raw)}`)
    return parsed.success ? [parsed.data] : []
  })
  return Promise.all(entries.map((entry) => readPlugin(entry, index)))
}

/** A local checkout to read the index from. */
export const indexFolder = (path: string): Tree => localTree(path)

let loaded: Promise<SitePlugin[]> | null = null
/** The index the site is built from, read once per build. */
export function loadPlugins(): Promise<SitePlugin[]> {
  const local = process.env.RAMU_PLUGINS_INDEX
  loaded ??= readIndex(local ? localTree(local) : githubTree(INDEX_REPO, 'main'))
  return loaded
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** What a plugin adds, in a few words each, as the listing's cards show it. */
export function addsSummary(plugin: SitePlugin): string[] {
  return [
    plugin.connectors.length ? count(plugin.connectors.length, 'connector', 'connectors') : null,
    plugin.skillCount ? count(plugin.skillCount, 'skill', 'skills') : null,
    plugin.mcpServers.length ? count(plugin.mcpServers.length, 'MCP server', 'MCP servers') : null,
    plugin.cli ? `${plugin.cli.binaries[0]} CLI` : null,
    plugin.deliverTargets.length ? count(plugin.deliverTargets.length, 'deploy target', 'deploy targets') : null,
    plugin.routines.length ? count(plugin.routines.length, 'routine', 'routines') : null,
  ].filter((part): part is string => !!part)
}

export const TRUST_ORDER: readonly PluginTrust[] = ['official', 'verified', 'community']
export { CATEGORY_LABEL }
