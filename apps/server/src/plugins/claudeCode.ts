// Reading and driving Claude Code's own plugins on this host. Listing only reads the login's config folder
// (`installed_plugins.json`, `known_marketplaces.json`, each marketplace's `marketplace.json`); the `claude plugin`
// commands run only when the person asks, with that login's CLAUDE_CONFIG_DIR.
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  RAMU_CLAUDE_MARKETPLACE,
  claudeCodeArgs,
  claudeCodeCommand,
  type ClaudeCodeAction,
  type ClaudeCodeMarketplace,
  type ClaudeCodeOffer,
  type ClaudeCodePlugins,
} from '@ramu/shared/claudeCodePlugins'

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
      z.object({ scope: z.string().optional(), version: z.string().optional(), installPath: z.string().optional() }),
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
      })
      .partial(),
    installLocation: z.string().optional(),
  }),
)
const catalog = z.object({
  plugins: z
    .array(z.object({ name: z.string(), description: z.string().optional(), category: z.string().optional() }).loose())
    .max(2000),
})
const manifest = z.object({ description: z.string().optional() }).loose()

/** The text a marketplace was added from. */
const sourceText = (source: z.infer<typeof marketplacesFile>[string]['source']) =>
  source.repo ?? source.url ?? source.path ?? source.source ?? ''

/** What Claude Code has for one login, read from `configDir` without running anything. */
export async function readClaudeCodePlugins(
  configDir: string,
  accountId: string,
): Promise<Omit<ClaudeCodePlugins, 'available'>> {
  const base = join(configDir, 'plugins')
  const installedRaw = installedFile.safeParse(await readJson(join(base, 'installed_plugins.json')))
  const known = marketplacesFile.safeParse(await readJson(join(base, 'known_marketplaces.json')))
  const settings = z
    .object({ enabledPlugins: z.record(z.string(), z.boolean()).optional() })
    .loose()
    .safeParse(await readJson(join(configDir, 'settings.json')))
  const enabledPlugins = settings.success ? (settings.data.enabledPlugins ?? {}) : {}

  const installedIds = new Set<string>()
  const installed = await Promise.all(
    Object.entries(installedRaw.success ? installedRaw.data.plugins : {}).flatMap(([id, entries]) => {
      const entry = entries[0]
      const at = id.lastIndexOf('@')
      if (!entry || at < 1) return []
      installedIds.add(id)
      return [
        (async () => {
          const folder = entry.installPath
          const parsed = folder
            ? manifest.safeParse(await readJson(join(folder, '.claude-plugin', 'plugin.json')))
            : null
          return {
            id,
            name: id.slice(0, at),
            marketplace: id.slice(at + 1),
            version: entry.version ?? '',
            description: parsed?.success ? (parsed.data.description ?? null) : null,
            scope: entry.scope ?? 'user',
            enabled: id in enabledPlugins ? enabledPlugins[id]! : null,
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
      return { name, source: sourceText(entry.source), plugins }
    }),
  )
  const added = marketplaces.some((market) => market.source.toLowerCase() === RAMU_CLAUDE_MARKETPLACE)
  const args = claudeCodeArgs({ kind: 'marketplace-add', source: RAMU_CLAUDE_MARKETPLACE })!
  return {
    accountId,
    installed: installed.sort((a, b) => a.name.localeCompare(b.name)),
    marketplaces,
    addRamu: added ? null : { source: RAMU_CLAUDE_MARKETPLACE, command: claudeCodeCommand(args) },
  }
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
  if (!args) return Promise.reject(new Error('That is not a plugin or marketplace Claude Code can add.'))
  const command = claudeCodeCommand(args)
  return new Promise((resolve, reject) => {
    execFile(binary, args, { env, timeout: 5 * 60_000, maxBuffer: 1_000_000, windowsHide: true }, (error, out, err) => {
      const output = `${out}${err}`.trim().slice(-4000)
      if (error) reject(new Error(output || `${command} failed.`))
      else resolve({ command, output })
    })
  })
}
