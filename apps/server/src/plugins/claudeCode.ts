// Reading and driving Claude Code's own plugins on this host. Listing only reads the login's config folder
// (`installed_plugins.json`, `known_marketplaces.json`, each marketplace's `marketplace.json`); the `claude plugin`
// commands run only when the person asks, with that login's CLAUDE_CONFIG_DIR.
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile, realpath } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'
import { z } from 'zod'
import { marketplaceOrigin, marketplaceSourceText, type PluginOrigin } from '@ramu/shared/pluginOrigin'
import { PLUGIN_NAME, readMcpServers, type InstalledPlugin } from '@ramu/shared/plugins'
import {
  MIRROR_PROVIDERS,
  claudeCodeName,
  mappableCounts,
  type ClaudeCodeLoginResult,
  type ClaudeCodeMirror,
  type ClaudeCodeParts,
  claudeCodeArgs,
  claudeCodeCommand,
  type ClaudeCodeAction,
  type ClaudeCodeMarketplace,
  type ClaudeCodeOffer,
  type ClaudeCodePlugins,
  type ClaudeCodeRemoval,
} from '@ramu/shared/claudeCodePlugins'
import { pluginUseOf } from '@ramu/shared/pluginUse'

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch {
    return null
  }
}

const installedFile = z.object({
  plugins: z.record(
    z.string(),
    z.array(
      z.object({
        scope: z.string().optional(),
        version: z.string().optional(),
        gitCommitSha: z.string().optional(),
        installPath: z.string().optional(),
        projectPath: z.string().optional(),
      }),
    ),
  ),
})
const marketplacesFile = z.record(
  z.string(),
  z.object({
    source: z
      .object({
        source: z.string().optional(),
        repo: z.string().optional(),
        url: z.string().optional(),
        path: z.string().optional(),
        ref: z.unknown().optional(),
      })
      .partial(),
    installLocation: z.string().optional(),
  }),
)
const catalog = z.object({
  plugins: z
    .array(
      z
        .object({
          name: z.string(),
          description: z.string().optional(),
          category: z.string().optional(),
          source: z.unknown().optional(),
        })
        .loose(),
    )
    .max(2000),
})
const manifest = z.object({ description: z.string().optional(), mcpServers: z.unknown().optional() }).loose()

/** Names of the files in a plugin's folder that end in `suffix`, without it; empty when the folder is missing. */
async function namesIn(folder: string, suffix: string): Promise<string[]> {
  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  return entries
    .filter((entry) => (suffix ? entry.isFile() && entry.name.endsWith(suffix) : entry.isDirectory()))
    .map((entry) => (suffix ? entry.name.slice(0, -suffix.length) : entry.name))
    .sort()
}

/**
 * What a plugin's folder holds, read from names and two small JSON files; nothing in it runs. Hooks, language servers
 * and output styles are listed as Claude-only because no other provider has them.
 */
export async function readPluginParts(
  folder: string,
  manifestJson: z.infer<typeof manifest> | null,
): Promise<ClaudeCodeParts> {
  const skills = (await namesIn(join(folder, 'skills'), '')).filter((name) =>
    existsSync(join(folder, 'skills', name, 'SKILL.md')),
  )
  const servers = manifestJson?.mcpServers
  const mcp = new Set<string>()
  for (const source of [
    existsSync(join(folder, '.mcp.json')) ? await readJson(join(folder, '.mcp.json')) : null,
    servers && typeof servers === 'object' ? { mcpServers: servers } : null,
  ])
    if (source) for (const server of readMcpServers(source).servers) mcp.add(server.name)
  const claudeOnly = [
    ...(existsSync(join(folder, 'hooks')) ? ['Hooks'] : []),
    ...(existsSync(join(folder, '.lsp.json')) ? ['Language servers'] : []),
    ...(existsSync(join(folder, 'output-styles')) ? ['Output styles'] : []),
  ]
  return {
    skills,
    commands: await namesIn(join(folder, 'commands'), '.md'),
    agents: await namesIn(join(folder, 'agents'), '.md'),
    mcp: [...mcp].sort(),
    claudeOnly,
  }
}

const COMMIT = /^[0-9a-f]{40}$/
type InstalledEntry = z.infer<typeof installedFile>['plugins'][string][number]

/** The login's own copy speaks for a plugin that single projects have too. */
const mainEntry = (entries: InstalledEntry[] | undefined) =>
  entries?.find((entry) => (entry.scope ?? 'user') === 'user') ?? entries?.[0]

const commitOf = (entry: InstalledEntry) =>
  entry.gitCommitSha && COMMIT.test(entry.gitCommitSha) ? entry.gitCommitSha : undefined

const marketplaceOf = (id: string) => id.slice(id.lastIndexOf('@') + 1)

/** Where each marketplace the login knows really is, by the name it was added under. */
export async function claudeCodeOrigins(configDir: string): Promise<(id: string) => PluginOrigin | undefined> {
  const known = marketplacesFile.safeParse(await readJson(join(configDir, 'plugins', 'known_marketplaces.json')))
  const origins = new Map(
    Object.entries(known.success ? known.data : {}).map(([name, { source }]) => [
      name,
      marketplaceOrigin(name, source),
    ]),
  )
  return (id) => origins.get(marketplaceOf(id))
}

/** What Claude Code recorded about a plugin it installed, beside its files: its version, commit and origin. */
export async function claudeCodeFacts(
  configDir: string,
  id: string,
): Promise<{ version?: string; commit?: string; origin?: PluginOrigin }> {
  const read = installedFile.safeParse(await readJson(join(configDir, 'plugins', 'installed_plugins.json')))
  const entry = read.success ? mainEntry(read.data.plugins[id]) : undefined
  return { version: entry?.version, commit: entry && commitOf(entry), origin: (await claudeCodeOrigins(configDir))(id) }
}

/** Where Claude Code reads the settings an organisation puts on this computer. */
const MANAGED_SETTINGS =
  process.platform === 'darwin'
    ? '/Library/Application Support/ClaudeCode/managed-settings.json'
    : process.platform === 'win32'
      ? 'C:\\Program Files\\ClaudeCode\\managed-settings.json'
      : '/etc/claude-code/managed-settings.json'

const enabledIn = z.object({ enabledPlugins: z.record(z.string(), z.boolean()).optional() }).loose()

/** The plugins an organisation's settings turn on, which no login can remove. */
async function managedPlugins(file: string): Promise<Set<string>> {
  const read = enabledIn.safeParse(await readJson(file))
  return new Set(
    Object.entries((read.success && read.data.enabledPlugins) || {}).flatMap(([id, on]) => (on ? [id] : [])),
  )
}

/** What can be removed of a plugin, from every place Claude Code has it installed for. */
function removalOf(
  id: string,
  entries: z.infer<typeof installedFile>['plugins'][string],
  managedIds: ReadonlySet<string>,
): ClaudeCodeRemoval {
  const args = claudeCodeArgs({ kind: 'uninstall', id })
  const managed = managedIds.has(id) || entries.some((entry) => entry.scope === 'managed')
  return {
    command:
      args && !managed && entries.some((entry) => (entry.scope ?? 'user') === 'user') ? claudeCodeCommand(args) : null,
    projects: entries.flatMap(({ scope, projectPath }) =>
      args && projectPath && (scope === 'project' || scope === 'local')
        ? [{ path: projectPath, command: claudeCodeCommand([...args, '--scope', scope]) }]
        : [],
    ),
    managed,
  }
}

/** What can be removed of one plugin right now, or null when Claude Code no longer has it. */
export async function claudeCodeRemoval(
  configDir: string,
  id: string,
  managedSettings = MANAGED_SETTINGS,
): Promise<ClaudeCodeRemoval | null> {
  const read = installedFile.safeParse(await readJson(join(configDir, 'plugins', 'installed_plugins.json')))
  const entries = read.success ? read.data.plugins[id] : undefined
  return entries?.length ? removalOf(id, entries, await managedPlugins(managedSettings)) : null
}

/** What Claude Code has for one login, read from `configDir` without running anything. */
export async function readClaudeCodePlugins(
  configDir: string,
  accountId: string,
  /** Ramu's copy of a plugin for its other providers, by the plugin's Claude Code id. */
  mirrorOf: (claudeId: string) => InstalledPlugin | null = () => null,
  managedSettings = MANAGED_SETTINGS,
): Promise<Omit<ClaudeCodePlugins, 'available'>> {
  const base = join(configDir, 'plugins')
  const installedRaw = installedFile.safeParse(await readJson(join(base, 'installed_plugins.json')))
  const known = marketplacesFile.safeParse(await readJson(join(base, 'known_marketplaces.json')))
  const originOf = await claudeCodeOrigins(configDir)
  const settings = enabledIn.safeParse(await readJson(join(configDir, 'settings.json')))
  const managed = await managedPlugins(managedSettings)
  const enabledPlugins = settings.success ? (settings.data.enabledPlugins ?? {}) : {}

  const installedIds = new Set<string>()
  const installed = await Promise.all(
    Object.entries(installedRaw.success ? installedRaw.data.plugins : {}).flatMap(([id, entries]) => {
      const entry = mainEntry(entries)
      const at = id.lastIndexOf('@')
      if (!entry || at < 1) return []
      installedIds.add(id)
      return [
        (async () => {
          const folder = entry.installPath
          const parsed = folder
            ? manifest.safeParse(await readJson(join(folder, '.claude-plugin', 'plugin.json')))
            : null
          const parts = folder
            ? await readPluginParts(folder, parsed?.success ? parsed.data : null)
            : { skills: [], commands: [], agents: [], mcp: [], claudeOnly: [] }
          const copy = mirrorOf(id)
          const mirror: ClaudeCodeMirror | null = copy
            ? {
                id: copy.id,
                enabled: copy.enabled,
                stale: copy.source.location !== folder,
                providers: copy
                  ? pluginUseOf(copy).providers.filter((provider) => provider !== 'claude-code')
                  : [...MIRROR_PROVIDERS],
                skills: copy.parts.skills.length,
                mcp: copy.parts.mcp.length,
              }
            : null
          const counts = mappableCounts(parts)
          return {
            id,
            name: claudeCodeName(id),
            marketplace: id.slice(at + 1),
            version: entry.version ?? '',
            commit: commitOf(entry),
            origin: originOf(id),
            description: parsed?.success ? (parsed.data.description ?? null) : null,
            scope: entry.scope ?? 'user',
            enabled: id in enabledPlugins ? enabledPlugins[id]! : null,
            accounts: [accountId],
            enabledByAccount: { [accountId]: id in enabledPlugins ? enabledPlugins[id]! : null },
            parts,
            mirror,
            unshareable: !PLUGIN_NAME.test(claudeCodeName(id))
              ? ('name' as const)
              : counts.skills + counts.mcp === 0
                ? ('empty' as const)
                : null,
            removal: removalOf(id, entries, managed),
          }
        })(),
      ]
    }),
  )

  const marketplaces: ClaudeCodeMarketplace[] = await Promise.all(
    Object.entries(known.success ? known.data : {}).map(async ([name, entry]) => {
      const location = entry.installLocation
      const parsed = location
        ? catalog.safeParse(await readJson(join(location, '.claude-plugin', 'marketplace.json')))
        : null
      const plugins: ClaudeCodeOffer[] = (parsed?.success ? parsed.data.plugins : []).map((plugin) => {
        const id = `${plugin.name}@${name}`
        return {
          id,
          name: plugin.name,
          description: plugin.description ?? '',
          category: plugin.category ?? null,
          installed: installedIds.has(id),
          command: claudeCodeCommand(['plugin', 'install', id]),
        }
      })
      return {
        name,
        source: marketplaceSourceText(entry.source),
        origin: marketplaceOrigin(name, entry.source),
        plugins,
      }
    }),
  )
  return {
    accountId,
    installed: installed.sort((a, b) => a.name.localeCompare(b.name)),
    marketplaces,
  }
}

/**
 * Reads Claude Code plugins across every signed-in Claude login on this host, merging installed plugins so each row
 * names every login that has it. Marketplaces are unioned across logins; an offer counts as installed once any login
 * has it (with the installed entry carrying the exact list of logins).
 */
export async function readClaudeCodePluginsMulti(
  logins: readonly { accountId: string; configDir: string }[],
  mirrorOf: (claudeId: string) => InstalledPlugin | null = () => null,
): Promise<Omit<ClaudeCodePlugins, 'available'>> {
  if (!logins.length) return { accountId: 'default', accounts: [], multiLogin: true, installed: [], marketplaces: [] }
  const reads = await Promise.all(
    logins.map((login) => readClaudeCodePlugins(login.configDir, login.accountId, mirrorOf)),
  )
  const installedMap = new Map<string, ClaudeCodePlugins['installed'][number]>()
  const marketplaceMap = new Map<string, ClaudeCodeMarketplace>()
  for (const read of reads) {
    for (const plugin of read.installed) {
      const existing = installedMap.get(plugin.id)
      if (!existing) {
        installedMap.set(plugin.id, {
          ...plugin,
          accounts: [...(plugin.accounts ?? [read.accountId])],
          enabledByAccount: { ...(plugin.enabledByAccount ?? { [read.accountId]: plugin.enabled }) },
        })
      } else {
        const accounts = [...new Set([...(existing.accounts ?? []), ...(plugin.accounts ?? [read.accountId])])]
        const enabledByAccount = {
          ...(existing.enabledByAccount ?? {}),
          ...(plugin.enabledByAccount ?? { [read.accountId]: plugin.enabled }),
        }
        const enabledValues = Object.values(enabledByAccount).filter((v): v is boolean => v !== null)
        installedMap.set(plugin.id, {
          ...existing,
          accounts,
          enabledByAccount,
          enabled: enabledValues.length ? enabledValues.some(Boolean) : existing.enabled,
          // Keep non-empty parts if the primary login had a stale or missing folder.
          parts:
            existing.parts.skills.length +
              existing.parts.commands.length +
              existing.parts.agents.length +
              existing.parts.mcp.length >
            0
              ? existing.parts
              : plugin.parts,
        })
      }
    }
    for (const market of read.marketplaces) {
      const existing = marketplaceMap.get(market.name)
      if (!existing) {
        marketplaceMap.set(market.name, { ...market, plugins: market.plugins.map((p) => ({ ...p })) })
        continue
      }
      const byId = new Map(existing.plugins.map((p) => [p.id, p]))
      for (const offer of market.plugins) {
        const prior = byId.get(offer.id)
        if (!prior) existing.plugins.push({ ...offer })
        else if (offer.installed) prior.installed = true
      }
    }
  }
  for (const market of marketplaceMap.values())
    for (const offer of market.plugins) offer.installed = installedMap.has(offer.id)
  return {
    accountId: logins[0]!.accountId,
    accounts: logins.map((login) => login.accountId),
    multiLogin: true,
    installed: [...installedMap.values()].sort((a, b) => a.name.localeCompare(b.name)),
    marketplaces: [...marketplaceMap.values()],
  }
}

/**
 * Finds a marketplace offer's local folder inside the login's marketplace checkout, if its entry uses a local relative
 * source (`./plugins/...`). Stays strictly inside the marketplace folder so a crafted marketplace file cannot read
 * elsewhere on disk.
 */
export async function claudeCodeOfferFolder(
  configDir: string,
  id: string,
): Promise<{ folder: string | null; description: string; marketplace: string }> {
  const at = id.lastIndexOf('@')
  const name = at > 0 ? id.slice(0, at) : id
  const marketplace = at > 0 ? id.slice(at + 1) : ''
  const known = marketplacesFile.safeParse(await readJson(join(configDir, 'plugins', 'known_marketplaces.json')))
  const entry = known.success ? known.data[marketplace] : undefined
  const location = entry?.installLocation
  if (!location || !isAbsolute(location)) return { folder: null, description: '', marketplace }
  const parsed = catalog.safeParse(await readJson(join(location, '.claude-plugin', 'marketplace.json')))
  const plugin = parsed.success ? parsed.data.plugins.find((item) => item.name === name) : undefined
  const description = plugin?.description ?? ''
  if (!plugin || typeof plugin.source !== 'string') return { folder: null, description, marketplace }
  const clean = plugin.source.replace(/^\.\//, '')
  if (!clean || clean.split('/').some((part) => !part || part === '..' || part === '.'))
    return { folder: null, description, marketplace }
  const [real, root] = await Promise.all([
    realpath(join(location, clean)).catch(() => null),
    realpath(location).catch(() => null),
  ])
  if (!real || !root) return { folder: null, description, marketplace }
  const inside = relative(root, real)
  return {
    folder: inside && !inside.startsWith('..') && !isAbsolute(inside) ? real : null,
    description,
    marketplace,
  }
}

/**
 * Runs a `claude plugin` command for each requested login using that login's own environment (`CLAUDE_CONFIG_DIR`).
 * Never stops on the first failure: returns every login's outcome so the caller can show partial failures plainly and
 * retry only the logins that failed.
 */
export async function runClaudeCodeBatch(
  logins: readonly { accountId: string; binary: string; env: NodeJS.ProcessEnv }[],
  action: ClaudeCodeAction,
  runner: typeof runClaudeCode = runClaudeCode,
): Promise<ClaudeCodeLoginResult[]> {
  const args = claudeCodeArgs(action)
  const fallbackCommand = args ? claudeCodeCommand(args) : `claude plugin ${action.kind} ${action.id}`
  const results: ClaudeCodeLoginResult[] = []
  for (const login of logins) {
    try {
      const ran = await runner(login.binary, login.env, action)
      results.push({ accountId: login.accountId, ok: true, command: ran.command, output: ran.output })
    } catch (error) {
      results.push({
        accountId: login.accountId,
        ok: false,
        command: fallbackCommand,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }
  return results
}

export interface ClaudeCodeRun {
  command: string
  output: string
}

/** Runs one `claude plugin` command with the login's environment. Rejects with the CLI's own message on failure. */
export function runClaudeCode(
  binary: string,
  env: NodeJS.ProcessEnv,
  action: ClaudeCodeAction,
): Promise<ClaudeCodeRun> {
  const args = claudeCodeArgs(action)
  if (!args) return Promise.reject(new Error('That is not a plugin name Claude Code takes.'))
  const command = claudeCodeCommand(args)
  return new Promise((resolve, reject) => {
    execFile(binary, args, { env, timeout: 5 * 60_000, maxBuffer: 1_000_000, windowsHide: true }, (error, out, err) => {
      const output = `${out}${err}`.trim().slice(-4000)
      if (error) reject(new Error(output || `${command} failed.`))
      else resolve({ command, output })
    })
  })
}

/**
 * Where Claude Code keeps an installed plugin, by its id: the folder `installed_plugins.json` names, only when it is
 * inside the login's plugins folder, so a changed file cannot point Ramu at some other part of the disk.
 */
export async function claudeCodeFolder(configDir: string, id: string): Promise<string | null> {
  const installedRaw = installedFile.safeParse(await readJson(join(configDir, 'plugins', 'installed_plugins.json')))
  const entries = installedRaw.success ? installedRaw.data.plugins[id] : undefined
  const folder = mainEntry(entries)?.installPath
  if (!folder || !isAbsolute(folder)) return null
  const [real, root] = await Promise.all([
    realpath(folder).catch(() => null),
    realpath(join(configDir, 'plugins')).catch(() => null),
  ])
  if (!real || !root) return null
  const inside = relative(root, real)
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? real : null
}
