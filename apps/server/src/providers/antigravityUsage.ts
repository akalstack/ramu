import { execFile } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { UsageReading } from '@ramu/shared/types'
import { newerVersion } from '@ramu/shared/version'
import { ANTIGRAVITY_APP_DATA, antigravityCliVersion } from './adapters/antigravity'
import { providerBinary, providerEnvironment } from './providerBinaries'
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

const WINDOWS: Record<string, UsageReading['window']> = { '5h': 'five_hour', weekly: 'weekly' }

/**
 * Readings from `agy usage --json`. Google meters model groups (Gemini, and Claude with GPT) apart, so each group's
 * windows carry its name as their scope. A disabled bucket is a window that does not apply right now.
 */
export function antigravityUsageReadings(stdout: string, now = Date.now()): UsageReading[] {
  let parsed: z.infer<typeof usageOutput>
  try {
    parsed = usageOutput.parse(JSON.parse(stdout.trim()))
  } catch {
    throw new Error('Antigravity returned usage Ramu cannot read.')
  }
  if (parsed.status !== 'SUCCESS') throw new Error('Antigravity could not read its usage.')
  return parsed.command.data.groups.flatMap((group) =>
    (group.buckets ?? []).flatMap((bucket): UsageReading[] => {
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
          usedPercent,
          ...(resetsAt ? { resetsAt } : {}),
          status: usedPercent >= 100 ? 'limited' : usedPercent >= 80 ? 'warning' : 'ok',
          updatedAt: now,
        },
      ]
    }),
  )
}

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
  const binary = providerBinary('antigravity')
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
  const stdout = await run(
    binary,
    ['usage', '--json'],
    { ...env, HOME: home, USERPROFILE: home, AGY_ACP_FORCE_FILE_STORAGE: '1', AGY_CLI_DISABLE_AUTO_UPDATE: '1' },
    home,
  )
  return stdout === null ? null : antigravityUsageReadings(stdout)
}
