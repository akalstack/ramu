import { execFile } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { ownerFromEnvironment } from '@ramu/shared/servers'

const run = promisify(execFile)

/** A process the system holds stopped, and the session or terminal its environment names as its owner. */
export interface StoppedProcess {
  pid: number
  ppid: number
  owner: string | null
}

/**
 * The stopped processes that are this host's threads' own, children before parents. A process whose environment cannot
 * be read (macOS hides that of its own shells) belongs with the stopped parent or child it is connected to.
 */
export function ownStopped(stopped: readonly StoppedProcess[], ours: (owner: string) => boolean): number[] {
  const byPid = new Map(stopped.map((entry) => [entry.pid, entry]))
  const top = (entry: StoppedProcess) => {
    const path = new Set<number>()
    let at = entry
    while (byPid.has(at.ppid) && !path.has(at.pid)) {
      path.add(at.pid)
      at = byPid.get(at.ppid)!
    }
    return { pid: at.pid, depth: path.size }
  }
  const tops = new Map(stopped.map((entry) => [entry.pid, top(entry)]))
  const owned = new Set(
    stopped.filter((entry) => entry.owner && ours(entry.owner)).map((entry) => tops.get(entry.pid)!.pid),
  )
  return stopped
    .filter((entry) => owned.has(tops.get(entry.pid)!.pid))
    .sort((a, b) => tops.get(b.pid)!.depth - tops.get(a.pid)!.depth)
    .map((entry) => entry.pid)
}

/** The stopped processes in `ps -axEww -o pid=,ppid=,stat=,command=`, which prints the environment after the command. */
export const parseStopped = (text: string): StoppedProcess[] =>
  text.split('\n').flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+T\S*\s+(.*)$/.exec(line)
    return match ? [{ pid: Number(match[1]), ppid: Number(match[2]), owner: ownerFromEnvironment(match[3]!) }] : []
  })

async function readStopped(): Promise<StoppedProcess[]> {
  if (process.platform === 'darwin') {
    const { stdout } = await run('/bin/ps', ['-axEww', '-o', 'pid=,ppid=,stat=,command='], {
      timeout: 5000,
      maxBuffer: 64_000_000,
    })
    return parseStopped(stdout)
  }
  if (process.platform !== 'linux') return []
  const found: StoppedProcess[] = []
  for (const name of (await readdir('/proc')).filter((entry) => /^\d+$/.test(entry))) {
    const stat = await readFile(`/proc/${name}/stat`, 'utf8').catch(() => '')
    const match = /\)\s+T\s+(\d+)/.exec(stat)
    if (!match) continue
    const environment = await readFile(`/proc/${name}/environ`, 'utf8').catch(() => '')
    found.push({ pid: Number(name), ppid: Number(match[1]), owner: ownerFromEnvironment(environment) })
  }
  return found
}

/**
 * Lets commands continue that an earlier run of the service left suspended: it resumes them as it stops, but not when
 * it was killed or crashed, and nothing else would. Run as the service starts, before it can suspend anything itself.
 */
export async function resumeLeftSuspended(
  ours: (owner: string) => boolean,
  read: () => Promise<StoppedProcess[]> = readStopped,
  signal: (pid: number) => void = (pid) => void process.kill(pid, 'SIGCONT'),
): Promise<number[]> {
  const pids = ownStopped(await read(), ours)
  for (const pid of pids)
    try {
      signal(pid)
    } catch {
      // It ended meanwhile.
    }
  return pids
}
