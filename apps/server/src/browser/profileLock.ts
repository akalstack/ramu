import { execFile } from 'node:child_process'
import { readlinkSync, rmSync } from 'node:fs'
import { hostname } from 'node:os'
import { join } from 'node:path'

/** What was found holding a profile folder Chromium refused to open. */
export type ProfileLockOutcome =
  /** No lock: the refusal had another cause. */
  | 'none'
  /** The lock was left by a browser that is gone; it was removed. */
  | 'cleared'
  /** Ramu's own browser from an earlier start still held the folder; it was closed and the lock removed. */
  | 'closed'
  /** Another program, or a browser on another computer sharing the folder, holds it; it was left alone. */
  | 'busy'

export interface ProfileLockSystem {
  /** The `<host>-<pid>` Chromium writes as the lock's link target, or null when there is no lock. */
  lockTarget(directory: string): string | null
  alive(pid: number): boolean
  /** The command line of a running process, or '' when it cannot be read. */
  command(pid: number): Promise<string>
  stop(pid: number, signal: NodeJS.Signals): void
  remove(path: string): void
  hostName(): string
  wait(ms: number): Promise<void>
}

const LOCK_FILES = ['SingletonLock', 'SingletonCookie', 'SingletonSocket']

/** Whether Chromium refused a profile folder because another browser holds it. */
export const profileInUse = (error: unknown): boolean =>
  /ProcessSingleton|SingletonLock|profile (directory )?is already in use/i.test(
    error instanceof Error ? error.message : String(error),
  )

/**
 * Frees a profile folder Chromium says is in use, when that is safe. A lock whose browser has gone (Ramu or the
 * computer stopped without closing it) is removed. A browser still running is closed only when its own command line
 * names this very folder as its profile: that is the host browser an earlier start of Ramu left behind, since nothing
 * else opens Ramu's folder. Anything else, and a lock written on another computer, is left alone.
 */
export async function releaseProfileLock(
  directory: string,
  system: ProfileLockSystem = nodeProfileLockSystem,
): Promise<ProfileLockOutcome> {
  if (process.platform === 'win32') return 'busy'
  const target = system.lockTarget(directory)
  if (!target) return 'none'
  const at = target.lastIndexOf('-')
  const host = target.slice(0, at)
  const pid = Number(target.slice(at + 1))
  if (at <= 0 || !Number.isSafeInteger(pid) || pid <= 1) return 'busy'
  if (host !== system.hostName()) return 'busy'
  const clear = () => {
    for (const name of LOCK_FILES) system.remove(join(directory, name))
  }
  if (!system.alive(pid)) {
    clear()
    return 'cleared'
  }
  const command = await system.command(pid)
  if (!command.includes(`--user-data-dir=${directory}`)) return 'busy'
  system.stop(pid, 'SIGTERM')
  for (let waited = 0; waited < 3_000 && system.alive(pid); waited += 100) await system.wait(100)
  if (system.alive(pid)) system.stop(pid, 'SIGKILL')
  for (let waited = 0; waited < 1_000 && system.alive(pid); waited += 100) await system.wait(100)
  if (system.alive(pid)) return 'busy'
  clear()
  return 'closed'
}

const nodeProfileLockSystem: ProfileLockSystem = {
  lockTarget: (directory) => {
    try {
      return readlinkSync(join(directory, 'SingletonLock'))
    } catch {
      return null
    }
  },
  alive: (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (error) {
      // EPERM means it exists but belongs to someone else.
      return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
  },
  command: (pid) =>
    new Promise((resolve) =>
      execFile('ps', ['-o', 'command=', '-p', String(pid)], { timeout: 5_000 }, (error, stdout) =>
        resolve(error ? '' : stdout.trim()),
      ),
    ),
  stop: (pid, signal) => {
    try {
      process.kill(pid, signal)
    } catch {
      // Gone already, or not ours to stop; the caller checks whether it is still running.
    }
  },
  remove: (path) => rmSync(path, { force: true }),
  hostName: () => hostname(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}
