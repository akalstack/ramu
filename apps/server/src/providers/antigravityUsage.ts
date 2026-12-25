import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { UsageReading } from '@ramu/shared/types'
import { newerVersion } from '@ramu/shared/version'
import { ANTIGRAVITY_APP_DATA, antigravityCliVersion, learnAntigravityCliVersion } from './adapters/antigravity'
import { learnedBinary, providerEnvironment } from './providerBinaries'
import { runnable } from './windowsCommand'

/** The first `agy` with the `usage` command. */
const ANTIGRAVITY_USAGE_MIN = '1.5.22'
const TOKEN_FILE = 'antigravity-oauth-token'
const READ_TIMEOUT_MS = 30_000

const usageOutput = z.object({
  status: z.string(),
  command: z.object({
    name: z.literal('usage'),
    data: z.object({
      groups: z
        .array(
          z.object({
            name: z.string().max(200).optional(),
            description: z.string().max(4000).optional(),
            buckets: z
              .array(
                z.object({
                  window: z.string().max(40).optional(),
                  disabled: z.boolean().optional(),
                  remaining_fraction: z.number().optional(),
                  reset_time: z.string().max(60).optional(),
                }),
              )
              .max(50)
              .optional(),
          }),
        )
        .max(20),
    }),
  }),
})

const EFFORT = 'minimal|low|medium|high|xhigh|max'

/** `agy models` lines ("gemini-4-neon-high\tGemini 4 Neon (High)") as each model's name and the ids it runs under. */
export function antigravityModelIds(stdout: string): Map<string, string[]> {
  const ids = new Map<string, string[]>()
  for (const line of stdout.split('\n')) {
    const [id, label] = line.trim().toLowerCase().split('\t')
    if (!id || !label) continue
    const name = label.replace(new RegExp(`\\s*\\((?:${EFFORT})\\)$`), '')
    const own = ids.get(name) ?? []
    ids.set(name, [...new Set([...own, id, id.replace(new RegExp(`-(?:${EFFORT})$`), '')])])
  }
  return ids
}

/** The model names a group's description lists: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5". */
const groupModels = (description: string | undefined): string[] =>
  /models within this group:(.+)$/is
    .exec(description ?? '')?.[1]
    ?.split(',')
    .map((name) => name.trim().replace(/\.$/, '').toLowerCase())
    .filter(Boolean) ?? []

const WINDOWS: Record<string, UsageReading['window']> = { '5h': 'five_hour', weekly: 'weekly' }

/**
 * Readings from `agy usage --json`. Google meters model groups (Gemini, and Claude with GPT) apart, so each group's
 * windows carry its name as their scope. A disabled bucket is a window that does not apply right now.
 */
export function antigravityUsageReadings(
  stdout: string,
  now = Date.now(),
  ids: ReadonlyMap<string, string[]> = new Map(),
): UsageReading[] {
  let parsed: z.infer<typeof usageOutput>
  try {
    parsed = usageOutput.parse(JSON.parse(stdout.trim()))
  } catch {
    throw new Error('Antigravity returned usage Ramu cannot read.')
  }
  if (parsed.status !== 'SUCCESS') throw new Error('Antigravity could not read its usage.')
  return parsed.command.data.groups.flatMap((group) => {
    // Only a list Ramu can name in full stands for the group; with a name it cannot place, the group's family decides.
    const names = groupModels(group.description)
    const models = names.every((name) => ids.has(name)) ? names.flatMap((name) => ids.get(name)!) : []
    return (group.buckets ?? []).flatMap((bucket): UsageReading[] => {
      const fraction = bucket.remaining_fraction
      if (bucket.disabled || fraction === undefined || !Number.isFinite(fraction)) return []
      const usedPercent = Math.max(0, Math.min(100, Math.round((1 - fraction) * 100)))
      const reset = Date.parse(bucket.reset_time ?? '')
      // An untouched bucket reports the Unix epoch: its window has not started.
      const resetsAt = Number.isFinite(reset) && reset > 0 ? reset : undefined
      const scope = group.name?.replace(/\s+models$/i, '').trim()
      return [
        {
          provider: 'antigravity',
          window: WINDOWS[bucket.window ?? ''] ?? 'quota',
          ...(scope ? { scope } : {}),
          ...(scope && models.length ? { models } : {}),
          usedPercent,
          ...(resetsAt ? { resetsAt } : {}),
          status: usedPercent >= 100 ? 'limited' : usedPercent >= 80 ? 'warning' : 'ok',
          updatedAt: now,
        },
      ]
    })
  })
}

/** The last `agy models` list, read again only when a usage report names a model it lacks. */
let knownModels = new Map<string, string[]>()

function run(file: string, args: string[], env: NodeJS.ProcessEnv, cwd: string): Promise<string | null> {
  const start = runnable(file, args)
  return new Promise((resolve, reject) =>
    execFile(
      start.file,
      start.args,
      { cwd, env, timeout: READ_TIMEOUT_MS, maxBuffer: 256 * 1024, windowsHide: true, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout)
        // The read follows this login's sign-in; a login that signed out has no quota to show.
        if (/please sign in/i.test(stderr)) return resolve(null)
        reject(new Error('Antigravity could not read its usage.'))
      },
    ),
  )
}

/**
 * One login's quota, read with the CLI's own `agy usage` without starting a chat. The command reads the sign-in from
 * `$HOME/.gemini/antigravity-cli`, while Ramu keeps each login's in its ACP folder, so the token is copied into a
 * private home beside it on every read: the read always follows the login's current sign-in. Logins signed in with a
 * key have no account quota and read nothing (null). A read that succeeds returns its windows, possibly none, so a limit
 * notice printed earlier gives way to it.
 */
export async function antigravityUsage(accountId?: string): Promise<UsageReading[] | null> {
  const binary = await learnedBinary('antigravity', learnAntigravityCliVersion)
  const version = antigravityCliVersion(binary)
  if (version && newerVersion(ANTIGRAVITY_USAGE_MIN, version)) return null
  const env = providerEnvironment('antigravity', undefined, accountId)
  const appData = join(env.GEMINI_HOME || join(homedir(), '.gemini'), ANTIGRAVITY_APP_DATA)
  const token = join(appData, TOKEN_FILE)
  const home = join(appData, 'usage-home')
  const copy = join(home, '.gemini', 'antigravity-cli', TOKEN_FILE)
  if (!existsSync(token)) {
    rmSync(copy, { force: true })
    return null
  }
  mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true, mode: 0o700 })
  copyFileSync(token, copy)
  chmodSync(copy, 0o600)
  const own = {
    ...env,
    HOME: home,
    USERPROFILE: home,
    AGY_ACP_FORCE_FILE_STORAGE: '1',
    AGY_CLI_DISABLE_AUTO_UPDATE: '1',
  }
  const stdout = await run(binary, ['usage', '--json'], own, home)
  if (stdout === null) return null
  const readings = antigravityUsageReadings(stdout, Date.now(), knownModels)
  const unplaced = /models within this group/i.test(stdout) && readings.some((r) => r.scope && !r.models)
  if (!unplaced) return readings
  // The quota still stands when the model list cannot be read.
  const listed = await run(binary, ['models'], own, home).catch(() => null)
  if (!listed) return readings
  knownModels = antigravityModelIds(listed)
  return antigravityUsageReadings(stdout, Date.now(), knownModels)
}
