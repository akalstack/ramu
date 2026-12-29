import { execFile } from 'node:child_process'
import { existsSync, realpathSync } from 'node:fs'
import { readdir, readFile, readlink } from 'node:fs/promises'
import { homedir } from 'node:os'
import { delimiter, isAbsolute, join } from 'node:path'
import { promisify } from 'node:util'
import { isPersonApp, linuxAppPaths, splitEnvironment, type AppProcess } from '@ramu/shared/personApps'

const run = promisify(execFile)
/** More parents than any app has between a helper and itself. */
const MAX_PARENTS = 16
const INSTALLED_MS = 60_000

export type ReadProcess = AppProcess & { ppid: number }

/** These processes with their parents; one that has ended is left out. A read that fails throws. */
async function readProcesses(pids: number[]): Promise<Map<number, ReadProcess>> {
  const found = new Map<number, ReadProcess>()
  if (process.platform === 'linux') {
    await Promise.all(
      pids.map(async (pid) => {
        const [stat, command, environment, executable] = await Promise.all([
          readFile(`/proc/${pid}/stat`, 'utf8').catch(() => ''),
          readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => ''),
          readFile(`/proc/${pid}/environ`, 'utf8').catch(() => ''),
          readlink(`/proc/${pid}/exe`).catch(() => ''),
        ])
        const ppid = /\)\s+\S+\s+(\d+)/.exec(stat)?.[1]
        if (ppid)
          found.set(pid, { ppid: Number(ppid), executable, command: command.replaceAll('\0', ' ').trim(), environment })
      }),
    )
    return found
  }
  if (process.platform !== 'darwin') return found
  const { stdout } = await run('/bin/ps', ['-Eww', '-o', 'pid=,ppid=,command=', '-p', pids.join(',')], {
    timeout: 5000,
    maxBuffer: 64_000_000,
  }).catch((error: { code?: unknown; stdout?: string }) => {
    // `ps` exits 1 when none of them runs any more.
    if (error.code === 1) return { stdout: error.stdout ?? '' }
    throw error
  })
  for (const line of stdout.split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)
    if (match) found.set(Number(match[1]), { ppid: Number(match[2]), ...splitEnvironment(match[3]!) })
  }
  return found
}

let installed: { at: number; paths: Promise<string[]> } | null = null

/** Where this host's desktop apps run from, by its menu entries; only Linux needs them. */
function installedPaths(): Promise<string[]> {
  if (process.platform !== 'linux') return Promise.resolve([])
  if (installed && Date.now() - installed.at < INSTALLED_MS) return installed.paths
  const folders = [
    join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'applications'),
    ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share')
      .split(delimiter)
      .filter(isAbsolute)
      .map((folder) => join(folder, 'applications')),
    '/var/lib/snapd/desktop/applications',
  ]
  const real = (program: string) => {
    const path = isAbsolute(program)
      ? program
      : (process.env.PATH ?? '')
          .split(delimiter)
          .map((folder) => join(folder, program))
          .find((file) => program && existsSync(file))
    try {
      return path ? realpathSync(path) : ''
    } catch {
      return ''
    }
  }
  const paths = Promise.all(
    [...new Set(folders)].map(async (folder) => {
      const names = (await readdir(folder).catch(() => [] as string[])).filter((name) => name.endsWith('.desktop'))
      return Promise.all(names.map((name) => readFile(join(folder, name), 'utf8').catch(() => '')))
    }),
  ).then((entries) => linuxAppPaths(entries.flat(), real))
  installed = { at: Date.now(), paths }
  return paths
}

/**
 * Which of these processes are the person's own installed apps, or were started by one: an app's helper, or a server
 * run from an editor's terminal. Parents are followed up to one of `roots`, the processes Ramu itself started. One that
 * ended meanwhile counts too, so nobody acts on a process id that may belong to another program by now.
 */
export async function personApps(
  pids: readonly number[],
  roots: ReadonlySet<number>,
  sources: { read: typeof readProcesses; installed: typeof installedPaths; platform: string } = {
    read: readProcesses,
    installed: installedPaths,
    platform: process.platform,
  },
): Promise<Set<number>> {
  if (!pids.length || !['darwin', 'linux'].includes(sources.platform)) return new Set()
  const known = new Map<number, ReadProcess>()
  const paths = await sources.installed()
  let next = [...new Set(pids)]
  for (let level = 0; next.length && level < MAX_PARENTS; level++) {
    const read = await sources.read(next)
    for (const [pid, entry] of read) known.set(pid, entry)
    next = [...new Set([...read].filter(([pid]) => !roots.has(pid)).map(([, entry]) => entry.ppid))].filter(
      (pid) => pid > 1 && !roots.has(pid) && !known.has(pid),
    )
  }
  const theirs = (pid: number) => {
    let at = pid
    for (let level = 0; level <= MAX_PARENTS && at > 1 && !roots.has(at); level++) {
      const entry = known.get(at)
      if (!entry) return at === pid
      if (isPersonApp(entry, sources.platform, process.env, paths)) return true
      at = entry.ppid
    }
    return false
  }
  return new Set(pids.filter(theirs))
}
